import type { Comic, ReaderJob } from "./types";
import { api } from "./api";
import { prepareReading } from "./reading-source";
import { browserPageBlob } from "./archive";
import { isNative, Device } from "./native";
import { nativeCache, deleteNativeCache, nativeRecords } from "./native-cache";
import { readingFetch as fetch } from "./network";

export type OfflineComic = {
  id: string;
  comic: Comic;
  cacheName: string;
  pages: string[];
  state: "partial" | "ready";
  downloaded: number;
  bytes: number;
  savedAt: number;
  sessionId: string;
};
export type DownloadTask = {
  id: string;
  phase: "preparing" | "saving" | "paused" | "error";
  downloaded: number;
  total: number;
  error?: string;
};
const DATABASE = "ween-device-library";
const CHANGE = "ween:offline-change";
const tasks = new Map<string, DownloadTask>();
const controllers = new Map<string, AbortController>();
let database: Promise<IDBDatabase> | undefined;
let workerReady: Promise<ServiceWorkerRegistration> | undefined;
const openPageCache = (name: string) =>
  isNative ? nativeCache(name) : caches.open(name);
const deletePageCache = (name: string) =>
  isNative ? deleteNativeCache(name) : caches.delete(name);
const changed = () => window.dispatchEvent(new Event(CHANGE));
export const subscribeDownloads = (fn: () => void) => {
  window.addEventListener(CHANGE, fn);
  return () => window.removeEventListener(CHANGE, fn);
};
export const downloadTasks = () => Object.fromEntries(tasks);
export function offlineSupported() {
  if (isNative) return true;
  return Boolean(
    window.isSecureContext &&
    "serviceWorker" in navigator &&
    "caches" in window &&
    "indexedDB" in window,
  );
}
export function formatBytes(bytes: number) {
  return bytes >= 1024 ** 3
    ? `${(bytes / 1024 ** 3).toFixed(1)} GB`
    : bytes >= 1024 ** 2
      ? `${(bytes / 1024 ** 2).toFixed(1)} MB`
      : `${Math.round(bytes / 1024)} KB`;
}

function openDatabase() {
  if (!database)
    database = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DATABASE, 1);
      request.onupgradeneeded = () =>
        request.result.createObjectStore("comics", { keyPath: "id" });
      request.onsuccess = () => {
        request.result.onversionchange = () => {
          request.result.close();
          database = undefined;
        };
        resolve(request.result);
      };
      request.onerror = () => {
        database = undefined;
        reject(request.error);
      };
      request.onblocked = () => {
        database = undefined;
        reject(new Error("Close other Ween tabs and try again."));
      };
    });
  return database;
}
async function recordsOperation<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("comics", mode);
    const request = operation(transaction.objectStore("comics"));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = () => reject(transaction.error || request.error);
    transaction.onabort = () =>
      reject(
        transaction.error || new Error("Device storage could not be updated."),
      );
  });
}
export async function offlineComics(): Promise<OfflineComic[]> {
  if (isNative) return nativeRecords("all");
  if (!offlineSupported()) return [];
  return recordsOperation("readonly", (store) => store.getAll());
}
async function recordById(id: string): Promise<OfflineComic | undefined> {
  if (isNative) return nativeRecords("get", id);
  return recordsOperation("readonly", (store) => store.get(id));
}
async function putRecord(record: OfflineComic) {
  if (isNative) await nativeRecords("put", record);
  else await recordsOperation("readwrite", (store) => store.put(record));
  changed();
}

export function installOfflineWorker() {
  if (isNative) return Promise.resolve(undefined);
  if (!offlineSupported())
    return Promise.reject(
      new Error(
        "Offline reading needs HTTPS. Open the secure hosted site, or use localhost on this computer.",
      ),
    );
  if (!workerReady)
    workerReady = (async () => {
      const registration = await navigator.serviceWorker.register("/sw.js", {
        updateViaCache: "none",
      });
      // A failed installation should not leave the download button waiting indefinitely.
      await Promise.race([
        navigator.serviceWorker.ready,
        new Promise((_, reject) =>
          setTimeout(
            () =>
              reject(
                new Error(
                  "The offline app is still installing. Reload once, then try again.",
                ),
              ),
            25000,
          ),
        ),
      ]);
      if (!navigator.serviceWorker.controller)
        await new Promise<void>((resolve, reject) => {
          const timeout = setTimeout(() => {
            navigator.serviceWorker.removeEventListener(
              "controllerchange",
              onChange,
            );
            reject(
              new Error(
                "Reload this page to finish installing offline reading.",
              ),
            );
          }, 8000);
          const onChange = () => {
            clearTimeout(timeout);
            navigator.serviceWorker.removeEventListener(
              "controllerchange",
              onChange,
            );
            resolve();
          };
          navigator.serviceWorker.addEventListener(
            "controllerchange",
            onChange,
          );
          if (navigator.serviceWorker.controller) onChange();
        });
      return registration;
    })().catch((error) => {
      workerReady = undefined;
      throw error;
    });
  return workerReady;
}
export async function requestPersistence() {
  if (isNative) return true;
  try {
    return (
      (await navigator.storage?.persisted?.()) ||
      (await navigator.storage?.persist?.()) ||
      false
    );
  } catch {
    return false;
  }
}
export async function deviceStorage() {
  if (isNative) {
    const records = await offlineComics();
    const usage = records.reduce((n, record) => n + record.bytes, 0);
    const available = await Device.storage()
      .then((result) => result.available)
      .catch(() => 0);
    return {
      usage,
      quota: available ? available + usage : 0,
      persistent: true,
    };
  }
  const estimate = await navigator.storage?.estimate?.().catch(() => undefined);
  const persistent = await navigator.storage?.persisted?.().catch(() => false);
  return {
    usage: estimate?.usage || 0,
    quota: estimate?.quota || 0,
    persistent: persistent || false,
  };
}

/** Verify every page before advertising a complete, offline-readable copy. */
export async function localComic(
  id: string,
): Promise<OfflineComic | undefined> {
  if (!offlineSupported()) return undefined;
  const record = await recordById(id);
  if (!record || record.state !== "ready") return undefined;
  const cache = await openPageCache(record.cacheName);
  const keys = new Set(
    (await cache.keys()).map((request) => new URL(request.url).pathname),
  );
  if (record.pages.every((page) => keys.has(page))) return record;
  record.state = "partial";
  record.downloaded = record.pages.filter((page) => keys.has(page)).length;
  await putRecord(record);
  return undefined;
}
export function pauseDownload(id: string) {
  controllers.get(id)?.abort();
}
if (typeof window !== "undefined" && isNative)
  window.addEventListener("ween:background", () => {
    for (const controller of controllers.values()) controller.abort();
  });
export async function removeDownload(id: string) {
  if (controllers.has(id))
    throw new Error("Pause this download before removing it.");
  const record = await recordById(id);
  if (record) {
    if (isNative) await nativeRecords("delete", id);
    else await recordsOperation("readwrite", (store) => store.delete(id));
    await deletePageCache(record.cacheName);
    if (isNative && record.comic.origin === "import")
      await (await import("./native-import")).removeImportedArchive(id);
  }
  tasks.delete(id);
  changed();
}
function updateTask(task: DownloadTask) {
  tasks.set(task.id, task);
  changed();
}
const abortError = () => new DOMException("Download paused.", "AbortError");
async function delay(ms: number, signal: AbortSignal) {
  if (signal.aborted) throw abortError();
  await new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}
async function prepare(comic: Comic, signal: AbortSignal, given?: ReaderJob) {
  let job = given || (await prepareReading(comic, signal));
  const start = Date.now();
  while (job.state !== "ready") {
    if (job.state === "error")
      throw new Error(job.error || "This copy could not be opened.");
    if (Date.now() - start > 12 * 60_000)
      throw new Error(
        "This copy is taking too long. Try a smaller issue or another copy.",
      );
    await delay(1500, signal);
    job = await api<ReaderJob>(`/api/reader/${job.id}`, { signal });
  }
  if (!job.pages?.length) throw new Error("This copy has no readable pages.");
  if (
    job.pages.some(
      (page) =>
        (!page.startsWith("/api/pages/") && !page.startsWith("/__browser/")) ||
        new URL(page, location.origin).origin !== location.origin,
    )
  )
    throw new Error("This copy contains invalid page links.");
  return job;
}

export async function keepOnDevice(comic: Comic, given?: ReaderJob) {
  if (controllers.has(comic.id)) return;
  if (controllers.size >= 2)
    throw new Error(
      "Two comics are already saving. Let one finish, then add another.",
    );
  const controller = new AbortController();
  controllers.set(comic.id, controller);
  let record: OfflineComic | undefined;
  updateTask({ id: comic.id, phase: "preparing", downloaded: 0, total: 0 });
  try {
    // Call during the user's gesture; Safari uses installation/interaction heuristics.
    void requestPersistence();
    await installOfflineWorker();
    const existing = await localComic(comic.id);
    if (existing) {
      tasks.delete(comic.id);
      return;
    }
    const job = await prepare(comic, controller.signal, given);
    const sourcePages = job.pages!;
    const old = await recordById(comic.id);
    const sessionKey = job.sourceKey || job.id;
    if (
      old &&
      old.sessionId === sessionKey &&
      old.pages.length === sourcePages.length
    )
      record = { ...old, comic };
    else {
      const token = crypto.randomUUID();
      record = {
        id: comic.id,
        comic,
        cacheName: `ween-comic-${comic.id}-${token}`,
        pages: sourcePages.map(
          (_, i) => `/__offline/${comic.id}/${token}/page/${i}`,
        ),
        state: "partial",
        downloaded: 0,
        bytes: 0,
        savedAt: Date.now(),
        sessionId: sessionKey,
      };
      await putRecord(record);
      if (old) await deletePageCache(old.cacheName);
    }
    const cache = await openPageCache(record.cacheName);
    const keys = new Set(
      (await cache.keys()).map((request) => new URL(request.url).pathname),
    );
    record.downloaded = record.pages.filter((page) => keys.has(page)).length;
    record.bytes = 0;
    for (const page of record.pages)
      if (keys.has(page))
        record.bytes +=
          Number((await cache.match(page))?.headers.get("Content-Length")) || 0;
    // Cache body bytes are counted when each page is saved; restarting keeps that tally.
    await putRecord(record);
    for (let i = 0; i < sourcePages.length; i++) {
      if (controller.signal.aborted) throw abortError();
      if (keys.has(record.pages[i])) continue;
      updateTask({
        id: comic.id,
        phase: "saving",
        downloaded: record.downloaded,
        total: sourcePages.length,
      });
      let blob: Blob;
      if (sourcePages[i].startsWith("/__browser/"))
        blob = await browserPageBlob(sourcePages[i], controller.signal);
      else {
        const response = await fetch(sourcePages[i], {
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(90_000),
          ]),
          cache: "no-store",
        });
        if (
          !response.ok ||
          !/^image\/(jpeg|png|webp|gif|avif)/.test(
            response.headers.get("content-type") || "",
          )
        )
          throw new Error(
            "A comic page could not be saved. Keep this tab open and resume to retry.",
          );
        blob = await response.blob();
      }
      await cache.put(
        record.pages[i],
        new Response(blob, {
          headers: {
            "Content-Type": blob.type,
            "Content-Length": String(blob.size),
          },
        }),
      );
      record.bytes += blob.size;
      record.downloaded++;
      await putRecord(record);
    }
    // Cover failures must never prevent reading the downloaded pages.
    try {
      if (isNative && comic.origin === "import") {
        const first = await cache.match(record.pages[0]);
        if (first) await cache.put(`/api/covers/${comic.id}`, first);
      } else {
        const cover = await fetch(`/api/covers/${comic.id}`, {
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(15_000),
          ]),
        });
        if (
          cover.ok &&
          /^image\//.test(cover.headers.get("content-type") || "")
        )
          await cache.put(`/api/covers/${comic.id}`, cover);
      }
    } catch {
      /* optional cover */
    }
    if (controller.signal.aborted) throw abortError();
    record.state = "ready";
    record.savedAt = Date.now();
    await putRecord(record);
    tasks.delete(comic.id);
  } catch (error) {
    const paused = controller.signal.aborted;
    const message =
      error instanceof DOMException && error.name === "QuotaExceededError"
        ? "Device storage is full. Remove a saved comic, then resume."
        : error instanceof Error
          ? error.message
          : "This comic could not be saved.";
    updateTask({
      id: comic.id,
      phase: paused ? "paused" : "error",
      downloaded: record?.downloaded || 0,
      total: record?.pages.length || 0,
      error: paused ? undefined : message,
    });
  } finally {
    controllers.delete(comic.id);
    changed();
  }
}
