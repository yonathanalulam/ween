import type { Comic, ReaderJob } from "./types";
import { api } from "./api";
import { readingFetch as fetch } from "./network";
type Entry = {
  name: string;
  offset: number;
  compressed: number;
  size: number;
  method: number;
  crc: number;
};
type Session = {
  id: string;
  proxy: string;
  entries: Entry[];
  whole?: Uint8Array;
  rar?: boolean;
  worker?: Worker;
  serial: number;
  pending: Map<
    number,
    {
      resolve: (data: any) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >;
};
const sessions = new Map<string, Session>();
const blobs = new Map<string, { blob: Blob }>();
const MAX_FULL = 96 * 1024 * 1024;
const u16 = (b: Uint8Array, n: number) =>
  new DataView(b.buffer, b.byteOffset, b.byteLength).getUint16(n, true);
const u32 = (b: Uint8Array, n: number) =>
  new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(n, true);
export function zipDirectory(bytes: Uint8Array, count: number): Entry[] {
  const result: Entry[] = [];
  let pos = 0,
    total = 0;
  if (count > 1200)
    throw new Error(
      "This archive has too many entries. Choose a single issue.",
    );
  for (let i = 0; i < count; i++) {
    if (pos + 46 > bytes.length || u32(bytes, pos) !== 0x02014b50)
      throw new Error("This comic has a damaged ZIP index.");
    const flags = u16(bytes, pos + 8),
      method = u16(bytes, pos + 10),
      crc = u32(bytes, pos + 16),
      compressed = u32(bytes, pos + 20),
      size = u32(bytes, pos + 24),
      length = u16(bytes, pos + 28),
      extra = u16(bytes, pos + 30),
      comment = u16(bytes, pos + 32),
      offset = u32(bytes, pos + 42);
    if (pos + 46 + length + extra + comment > bytes.length)
      throw new Error("This comic has a damaged ZIP index.");
    const name = new TextDecoder().decode(
      bytes.subarray(pos + 46, pos + 46 + length),
    );
    pos += 46 + length + extra + comment;
    if (!/\.(jpe?g|png|webp|gif)$/i.test(name) || name.startsWith("__MACOSX/"))
      continue;
    if (
      flags & 1 ||
      ![0, 8].includes(method) ||
      size > 32 * 1024 * 1024 ||
      compressed > 32 * 1024 * 1024 ||
      offset === 0xffffffff
    )
      throw new Error(
        "This comic uses an unsupported, encrypted, or oversized page.",
      );
    total += size;
    if (total > 1024 ** 3)
      throw new Error("This comic exceeds the browser reading limit.");
    result.push({ name, offset, compressed, size, method, crc });
  }
  if (!result.length)
    throw new Error("No comic images were found in this archive.");
  return result.sort((a, b) =>
    a.name.localeCompare(b.name, "en", { numeric: true }),
  );
}
async function bounded(response: Response, max: number) {
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(
      data?.error || "This copy could not be read. Try another copy.",
    );
  }
  if (Number(response.headers.get("content-length")) > max) {
    await response.body?.cancel();
    throw new Error(
      "This copy is too large for a full browser download. Choose a direct CBZ copy.",
    );
  }
  const reader = response.body!.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > max)
        throw new Error("This copy exceeds the browser reading limit.");
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel();
    throw error;
  }
  const bytes = new Uint8Array(total);
  let n = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, n);
    n += chunk.length;
  }
  return bytes;
}
async function range(
  session: Session,
  start: number,
  end: number,
  signal?: AbortSignal,
) {
  if (session.whole) {
    if (start < 0 || end >= session.whole.length)
      throw new Error("Invalid archive offset.");
    return session.whole.subarray(start, end + 1);
  }
  if (start < 0 || end < start || end - start > 34 * 1024 * 1024)
    throw new Error("Invalid page range.");
  const response = await fetch(session.proxy, {
    headers: { Range: `bytes=${start}-${end}` },
    signal: signal || AbortSignal.timeout(45000),
    cache: "no-store",
  });
  if (response.status !== 206) {
    await response.body?.cancel();
    throw new Error(
      "This host stopped supporting page streaming. Try another copy.",
    );
  }
  const location = response.headers
    .get("content-range")
    ?.match(/^bytes (\d+)-(\d+)\/(\d+)$/);
  if (
    !location ||
    Number(location[1]) !== start ||
    Number(location[2]) !== end
  ) {
    await response.body?.cancel();
    throw new Error("The host returned an incorrect page range.");
  }
  return bounded(response, end - start + 1);
}
function rpc(
  session: Session,
  message: Record<string, unknown>,
  transfer: Transferable[] = [],
): Promise<any> {
  if (!session.worker) {
    session.worker = new Worker(
      new URL("./archive-worker.ts", import.meta.url),
      { type: "module" },
    );
    session.worker.onmessage = (event) => {
      const task = session.pending.get(event.data.id);
      if (!task) return;
      clearTimeout(task.timer);
      session.pending.delete(event.data.id);
      if (event.data.error) task.reject(new Error(event.data.error));
      else task.resolve(event.data);
    };
    session.worker.onerror = () => {
      for (const task of session.pending.values()) {
        clearTimeout(task.timer);
        task.reject(
          new Error("This archive could not be processed. Choose a CBZ copy."),
        );
      }
      session.pending.clear();
    };
  }
  const id = ++session.serial;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      session.worker?.terminate();
      session.worker = undefined;
      for (const task of session.pending.values())
        task.reject(
          new Error("This page took too long to unpack. Choose a CBZ copy."),
        );
      session.pending.clear();
    }, 20000);
    session.pending.set(id, { resolve, reject, timer });
    session.worker!.postMessage({ id, ...message }, transfer);
  });
}
export async function prepareBrowserComic(
  comic: Comic,
  copy?: number,
): Promise<ReaderJob> {
  const details = await api<Comic>(`/api/comics/${comic.id}`);
  const order =
    copy === undefined
      ? details.links
          .map((l, i) => ({
            i,
            score: /download now|main server/i.test(l.label)
              ? 10
              : /pixeldrain/i.test(l.label)
                ? 8
                : 0,
          }))
          .sort((a, b) => b.score - a.score)
          .slice(0, 4)
          .map((l) => l.i)
      : [copy];
  let error: unknown;
  for (const index of order) {
    const id = crypto.randomUUID();
    const session: Session = {
      id,
      proxy: `/api/archive/${comic.id}?copy=${index}`,
      entries: [],
      serial: 0,
      pending: new Map(),
    };
    try {
      const response = await fetch(session.proxy, {
        headers: { Range: "bytes=-65557" },
        signal: AbortSignal.timeout(45000),
        cache: "no-store",
      });
      let tail: Uint8Array, total: number, start: number;
      if (response.status === 206) {
        const r = response.headers
          .get("content-range")
          ?.match(/^bytes (\d+)-(\d+)\/(\d+)$/);
        if (!r) throw new Error("This host returned no archive size.");
        start = Number(r[1]);
        total = Number(r[3]);
        tail = await bounded(response, 65557);
      } else {
        session.whole = await bounded(response, MAX_FULL);
        tail = session.whole;
        total = tail.length;
        start = 0;
      }
      let end = -1;
      for (let n = tail.length - 22; n >= 0; n--)
        if (
          u32(tail, n) === 0x06054b50 &&
          n + 22 + u16(tail, n + 20) === tail.length
        ) {
          end = n;
          break;
        }
      if (end < 0) {
        if (total > MAX_FULL)
          throw new Error(
            "This copy is not a streamable CBZ. RAR copies must be under 96 MB on the free reader.",
          );
        const whole =
          session.whole ||
          (await bounded(
            await fetch(session.proxy, { signal: AbortSignal.timeout(90000) }),
            MAX_FULL,
          ));
        if (new TextDecoder().decode(whole.subarray(0, 4)) !== "Rar!")
          throw new Error("This is not a supported CBZ or CBR comic.");
        const data = whole.buffer.slice(
          whole.byteOffset,
          whole.byteOffset + whole.byteLength,
        );
        const result = await rpc(session, { type: "rar-init", data }, [data]);
        session.rar = true;
        session.whole = undefined;
        session.entries = result.entries.map((name: string) => ({
          name,
          offset: 0,
          compressed: 0,
          size: 0,
          method: 0,
          crc: 0,
        }));
      } else {
        const count = u16(tail, end + 10),
          length = u32(tail, end + 12),
          offset = u32(tail, end + 16);
        if (
          u16(tail, end + 4) ||
          u16(tail, end + 6) ||
          count !== u16(tail, end + 8) ||
          length > 2 * 1024 * 1024 ||
          offset === 0xffffffff ||
          offset + length > total
        )
          throw new Error(
            "ZIP64 and multipart archives are not supported by the free reader.",
          );
        const directory =
          offset >= start
            ? tail.subarray(offset - start, offset - start + length)
            : await range(session, offset, offset + length - 1);
        session.entries = zipDirectory(directory, count);
      }
      sessions.set(id, session);
      if (sessions.size > 3) {
        const old = sessions.keys().next().value!;
        if (old !== id) releaseBrowserJob(`browser-${old}`);
      }
      return {
        id: `browser-${id}`,
        sourceKey: `${details.links[index].url}:${total}:${session.entries.map((e) => e.crc).join(",")}`,
        state: "ready",
        progress: 100,
        pages: session.entries.map((_, i) => `/__browser/${id}/${i}`),
      };
    } catch (e) {
      session.worker?.terminate();
      error = e;
    }
  }
  throw error || new Error("No direct reading copies are available.");
}
/** The same bounded decoder is used for archives chosen through the iOS Files picker. */
export async function prepareLocalArchive(file: File): Promise<ReaderJob> {
  if (!file.size || file.size > MAX_FULL)
    throw new Error("Choose a CBZ or CBR file no larger than 96 MB.");
  const whole = new Uint8Array(await file.arrayBuffer());
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", whole));
  const sourceKey = `import:${Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("")}`;
  const id = crypto.randomUUID();
  const session: Session = {
    id,
    proxy: "",
    entries: [],
    whole,
    serial: 0,
    pending: new Map(),
  };
  try {
    if (new TextDecoder().decode(whole.subarray(0, 4)) === "Rar!") {
      const data = whole.slice().buffer;
      const result = await rpc(session, { type: "rar-init", data }, [data]);
      session.rar = true;
      session.whole = undefined;
      session.entries = result.entries.map((name: string) => ({
        name,
        offset: 0,
        compressed: 0,
        size: 0,
        method: 0,
        crc: 0,
      }));
    } else {
      let end = -1;
      for (
        let pos = whole.length - 22;
        pos >= Math.max(0, whole.length - 65557);
        pos--
      )
        if (
          u32(whole, pos) === 0x06054b50 &&
          pos + 22 + u16(whole, pos + 20) === whole.length
        ) {
          end = pos;
          break;
        }
      if (end < 0) throw new Error("This file is not a supported CBZ or CBR.");
      const count = u16(whole, end + 10),
        length = u32(whole, end + 12),
        offset = u32(whole, end + 16);
      if (
        u16(whole, end + 4) ||
        u16(whole, end + 6) ||
        count !== u16(whole, end + 8) ||
        length > 2 * 1024 * 1024 ||
        offset === 0xffffffff ||
        offset + length > end
      )
        throw new Error("ZIP64 and multipart comics are not supported.");
      session.entries = zipDirectory(
        whole.subarray(offset, offset + length),
        count,
      );
    }
    sessions.set(id, session);
    if (sessions.size > 3)
      releaseBrowserJob(`browser-${sessions.keys().next().value!}`);
    return {
      id: `browser-${id}`,
      sourceKey,
      state: "ready",
      progress: 100,
      pages: session.entries.map((_, page) => `/__browser/${id}/${page}`),
    };
  } catch (error) {
    session.worker?.terminate();
    throw error;
  }
}
export function bitmapSize(bytes: Uint8Array): {
  width: number;
  height: number;
} {
  const ascii = (a: number, b: number) =>
    new TextDecoder().decode(bytes.subarray(a, b));
  if (bytes.length >= 24 && bytes[0] === 137 && ascii(1, 4) === "PNG") {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }
  if (bytes.length >= 10 && /^GIF8[79]a$/.test(ascii(0, 6)))
    return { width: u16(bytes, 6), height: u16(bytes, 8) };
  if (bytes[0] === 255 && bytes[1] === 216) {
    let p = 2;
    while (p + 9 < bytes.length) {
      if (bytes[p] !== 255) break;
      const marker = bytes[p + 1];
      if (marker === 0xd9 || marker === 0xda) break;
      const length = bytes[p + 2] * 256 + bytes[p + 3];
      if (length < 2) break;
      if (
        [
          0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd,
          0xce, 0xcf,
        ].includes(marker)
      )
        return {
          width: bytes[p + 7] * 256 + bytes[p + 8],
          height: bytes[p + 5] * 256 + bytes[p + 6],
        };
      p += 2 + length;
    }
  }
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") {
    if (ascii(12, 16) === "VP8X" && bytes.length >= 30)
      return {
        width: 1 + bytes[24] + (bytes[25] << 8) + (bytes[26] << 16),
        height: 1 + bytes[27] + (bytes[28] << 8) + (bytes[29] << 16),
      };
    if (ascii(12, 16) === "VP8L" && bytes.length >= 25) {
      const bits = u32(bytes, 21);
      return {
        width: (bits & 0x3fff) + 1,
        height: ((bits >>> 14) & 0x3fff) + 1,
      };
    }
    if (ascii(12, 16) === "VP8 " && bytes.length >= 30)
      return {
        width: u16(bytes, 26) & 0x3fff,
        height: u16(bytes, 28) & 0x3fff,
      };
  }
  throw new Error("This page is not a supported bitmap image.");
}
export async function browserPageBlob(
  url: string,
  signal?: AbortSignal,
): Promise<Blob> {
  if (!url.startsWith("/__browser/")) {
    const response = await fetch(url, { signal, cache: "no-store" });
    if (!response.ok) throw new Error("This page could not be read.");
    return response.blob();
  }
  const cached = blobs.get(url);
  if (cached) return cached.blob;
  const [, , id, page] = url.split("/");
  const session = sessions.get(id),
    entry = session?.entries[Number(page)];
  if (!session || !entry)
    throw new Error("Reopen this comic to restore its reading session.");
  let bytes: Uint8Array;
  if (session.rar)
    bytes = new Uint8Array(
      (await rpc(session, { type: "rar-page", name: entry.name })).data,
    );
  else {
    const header = await range(
      session,
      entry.offset,
      entry.offset + 29,
      signal,
    );
    if (u32(header, 0) !== 0x04034b50)
      throw new Error("This comic has a damaged page header.");
    const start = entry.offset + 30 + u16(header, 26) + u16(header, 28);
    const compressed = await range(
      session,
      start,
      start + entry.compressed - 1,
      signal,
    );
    const data = compressed.slice().buffer;
    bytes = new Uint8Array(
      (
        await rpc(
          session,
          {
            type: entry.method === 0 ? "stored" : "inflate",
            data,
            size: entry.size,
            crc: entry.crc,
          },
          [data],
        )
      ).data,
    );
  }
  const dimensions = bitmapSize(bytes);
  if (
    !dimensions.width ||
    !dimensions.height ||
    dimensions.width * dimensions.height > 32_000_000
  )
    throw new Error("This page exceeds the safe image dimensions.");
  const bitmap = await createImageBitmap(new Blob([bytes.slice().buffer]));
  try {
    const ratio = Math.min(1, 2400 / bitmap.width, 12000 / bitmap.height),
      canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas is unavailable.");
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) =>
          b
            ? resolve(b)
            : reject(new Error("This page could not be prepared.")),
        "image/webp",
        0.9,
      ),
    );
    blobs.set(url, { blob });
    while (blobs.size > 8) {
      const first = blobs.keys().next().value!;
      blobs.delete(first);
    }
    return blob;
  } finally {
    bitmap.close();
  }
}
export function releaseBrowserJob(jobId: string) {
  const id = jobId.replace(/^browser-/, "");
  const session = sessions.get(id);
  session?.worker?.terminate();
  sessions.delete(id);
  for (const [url] of blobs)
    if (url.startsWith(`/__browser/${id}/`)) {
      blobs.delete(url);
    }
}
