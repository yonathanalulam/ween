import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import type { Comic, ReaderJob } from "../src/types";
import { remote } from "./network";
import { clientError } from "./security";

export const cacheRoot = path.resolve(process.env.CACHE_DIR || ".cache");
const jobs = new Map<string, ReaderJob & { key: string; at: number }>();
const queue: (() => Promise<void>)[] = [];
let active = 0;
const maxArchive =
  Math.min(1024, Math.max(10, Number(process.env.MAX_ARCHIVE_MB) || 512)) *
  1024 *
  1024;
const maxCache =
  Math.max(2048, Number(process.env.CACHE_MAX_MB) || 4096) * 1024 * 1024;
function drain() {
  while (active < 2 && queue.length) {
    const next = queue.shift()!;
    active++;
    void next().finally(() => {
      active--;
      drain();
    });
  }
}
export function publicJob(job: ReaderJob): ReaderJob {
  return {
    id: job.id,
    state: job.state,
    progress: job.progress,
    pages: job.pages,
    error: job.error,
  };
}
export function jobById(id: string) {
  const job = jobs.get(id);
  if (job) job.at = Date.now();
  return job;
}
function directory(id: string) {
  if (!/^[a-f\d-]{36}$/.test(id)) throw new Error("Invalid reader session.");
  const value = path.resolve(cacheRoot, id);
  if (!value.startsWith(cacheRoot + path.sep))
    throw new Error("Invalid cache path.");
  return value;
}
async function extract(file: string, destination: string): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const child = fork(
      fileURLToPath(new URL("./extract.ts", import.meta.url)),
      ["--extract", file, destination],
      {
        execArgv: ["--max-old-space-size=1024", "--import", "tsx"],
        stdio: ["ignore", "ignore", "pipe", "ipc"],
        env: {
          NODE_ENV: "production",
          PATH: process.env.PATH,
          TEMP: process.env.TEMP,
          TMP: process.env.TMP,
        },
      },
    );
    const timeout = setTimeout(() => {
      child.kill();
      reject(
        new Error("This comic took too long to unpack. Try a smaller issue."),
      );
    }, 120_000);
    child.once("message", (message: { pages?: string[]; error?: string }) => {
      clearTimeout(timeout);
      if (message.pages) resolve(message.pages);
      else reject(new Error(message.error || "Could not extract this comic."));
    });
    child.once("error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    child.once("exit", (code) => {
      clearTimeout(timeout);
      if (code !== 0)
        reject(
          new Error(
            "Could not unpack this comic. It may be damaged, password-protected, or too large.",
          ),
        );
    });
  });
}
export function directFileUrl(value: string) {
  const url = new URL(value);
  if (["pixeldrain.com", "pixeldrain.net"].includes(url.hostname)) {
    const id = url.pathname.match(/^\/u\/([a-zA-Z0-9]+)$/)?.[1];
    if (id) return `https://pixeldrain.com/api/file/${id}?download`;
  }
  return value;
}
async function download(url: string, file: string, job: ReaderJob) {
  const signal = AbortSignal.timeout(240_000);
  let response = await remote(directFileUrl(url), signal);
  const resolved = directFileUrl(response.url);
  if (resolved !== response.url) {
    await response.body?.cancel();
    response = await remote(resolved, signal);
  }
  const contentType = response.headers.get("content-type") || "";
  const length = Number(response.headers.get("content-length"));
  if (/text\/html|application\/json/.test(contentType)) {
    await response.body?.cancel();
    throw new Error(
      "This copy leads to a host page instead of a comic file. Choose another copy or open the source.",
    );
  }
  if (length > maxArchive) {
    await response.body?.cancel();
    throw new Error(
      `This archive exceeds the server’s ${Math.round(maxArchive / 1024 / 1024)} MB limit. Try a single issue.`,
    );
  }
  if (!response.body) throw new Error("This copy returned no file.");
  const stream = fs.createWriteStream(file);
  let bytes = 0;
  // Attach an error listener before writing so disk errors cannot crash the server.
  let diskError: Error | undefined;
  stream.on("error", (error) => {
    diskError = error;
  });
  try {
    for await (const chunk of response.body) {
      bytes += chunk.length;
      if (bytes > maxArchive)
        throw new Error("This comic exceeds the server archive limit.");
      if (diskError) throw diskError;
      if (!stream.write(chunk)) await once(stream, "drain");
      job.progress = length
        ? Math.min(94, Math.round((bytes / length) * 94))
        : Math.min(90, Math.round((bytes / maxArchive) * 90));
    }
    stream.end();
    await once(stream, "finish");
  } catch (error) {
    stream.destroy();
    throw error;
  }
}
export function prepare(comic: Comic, linkIndex?: number) {
  const key = `${comic.id}:${linkIndex ?? "auto"}`;
  const existing = [...jobs.values()].find(
    (j) => j.key === key && j.state !== "error",
  );
  if (existing) {
    existing.at = Date.now();
    return publicJob(existing);
  }
  if (jobs.size >= 80 || queue.length >= 8)
    throw new Error("The reading room is busy. Please try again shortly.");
  const links =
    linkIndex === undefined
      ? [...comic.links]
          .sort((a, b) => score(b.label) - score(a.label))
          .slice(0, 4)
      : comic.links.slice(linkIndex, linkIndex + 1);
  if (!links.length)
    throw new Error(
      "No downloadable copies are available. Open the source for other reading options.",
    );
  const id = randomUUID();
  const job = {
    id,
    state: "queued" as ReaderJob["state"],
    progress: 0,
    key,
    at: Date.now(),
  };
  jobs.set(id, job);
  queue.push(async () => {
    const root = directory(id);
    const pagesDir = path.join(root, "pages");
    const file = path.join(root, "archive");
    try {
      await trimCache();
      await fs.promises.mkdir(root, { recursive: true });
      let lastError: unknown;
      for (const link of links) {
        try {
          job.state = "downloading";
          job.progress = 0;
          await download(link.url, file, job);
          job.state = "extracting";
          const pages = await extract(file, pagesDir);
          Object.assign(job, {
            state: "ready",
            progress: 100,
            pages: pages.map((p) => `/api/pages/${id}/pages/${p}`),
          });
          await fs.promises.unlink(file).catch(() => {});
          return;
        } catch (error) {
          lastError = error;
          await fs.promises.rm(pagesDir, { recursive: true, force: true });
        }
      }
      throw lastError || new Error("No copies could be opened.");
    } catch (error) {
      Object.assign(job, {
        state: "error",
        error:
          error instanceof Error
            ? clientError(error)
            : "This comic could not be prepared.",
      });
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
  drain();
  return publicJob(job);
}
function score(label: string) {
  return /download now|main server|direct/i.test(label)
    ? 10
    : /pixeldrain/i.test(label)
      ? 8
      : /mediafire/i.test(label)
        ? 3
        : 0;
}
export async function cleanCache() {
  await fs.promises.mkdir(cacheRoot, { recursive: true });
  for (const [id, job] of jobs) {
    if (
      Date.now() - job.at > 6 * 3600_000 &&
      ["ready", "error"].includes(job.state)
    ) {
      jobs.delete(id);
      await fs.promises.rm(directory(id), { recursive: true, force: true });
    }
  }
  // Sessions do not survive process restarts; remove only our expired UUID directories.
  for (const entry of await fs.promises.readdir(cacheRoot)) {
    if (!/^[a-f\d-]{36}$/.test(entry) || jobs.has(entry)) continue;
    const target = directory(entry);
    const stat = await fs.promises.stat(target);
    if (Date.now() - stat.mtimeMs > 6 * 3600_000)
      await fs.promises.rm(target, { recursive: true, force: true });
  }
  await trimCache();
}
async function trimCache() {
  await fs.promises.mkdir(cacheRoot, { recursive: true });
  const directories: {
    id: string;
    bytes: number;
    at: number;
    active: boolean;
  }[] = [];
  for (const id of await fs.promises.readdir(cacheRoot)) {
    if (!/^[a-f\d-]{36}$/.test(id)) continue;
    const root = directory(id);
    const stat = await fs.promises.stat(root);
    let bytes = 0;
    for (const child of await fs.promises.readdir(root)) {
      const target = path.join(root, child);
      const childStat = await fs.promises.stat(target);
      if (childStat.isFile()) bytes += childStat.size;
      else if (child === "pages")
        for (const page of await fs.promises.readdir(target))
          bytes += (await fs.promises.stat(path.join(target, page))).size;
    }
    const job = jobs.get(id);
    directories.push({
      id,
      bytes,
      at: job?.at || stat.mtimeMs,
      active: Boolean(job && !["ready", "error"].includes(job.state)),
    });
  }
  let total = directories.reduce((n, d) => n + d.bytes, 0);
  for (const dir of directories.sort((a, b) => a.at - b.at)) {
    if (total < maxCache - 1024 * 1024 * 1024) break;
    if (dir.active) continue;
    jobs.delete(dir.id);
    await fs.promises.rm(directory(dir.id), { recursive: true, force: true });
    total -= dir.bytes;
  }
}
