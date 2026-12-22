import { nativeCache, nativeRecords } from "./native-cache";
import { readingFetch } from "./network";

const pending = new Map<string, Promise<string | undefined>>();
export function nativeCoverSource(id: string): Promise<string | undefined> {
  if (!/^\d{1,10}$/.test(id)) return Promise.resolve(undefined);
  const active = pending.get(id);
  if (active) return active;
  const task = (async () => {
    const path = `/api/covers/${id}`;
    const record = await nativeRecords("get", id);
    if (record) {
      const source = await (await nativeCache(record.cacheName)).source(path);
      if (source) return source;
    }
    const cache = await nativeCache("ween-covers");
    const local = await cache.source(path);
    if (local) return local;
    if (!navigator.onLine) return;
    const response = await readingFetch(path);
    if (
      !response.ok ||
      !/^image\/(jpeg|png|webp|gif|avif)/.test(
        response.headers.get("content-type") || "",
      )
    )
      return;
    await cache.put(path, response);
    return cache.source(path);
  })().finally(() => pending.delete(id));
  pending.set(id, task);
  return task;
}
