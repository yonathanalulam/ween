import { Capacitor } from "@capacitor/core";
import { Filesystem, Directory, Encoding } from "@capacitor/filesystem";
import { Preferences } from "@capacitor/preferences";

const directory = Directory.LibraryNoCloud;
const ROOT = "ween";
type Item = {
  path: string;
  headers: Record<string, string>;
  size: number;
  file: string;
};
const locks = new Map<string, Promise<unknown>>();
async function locked<T>(key: string, action: () => Promise<T>): Promise<T> {
  const task = (locks.get(key) || Promise.resolve())
    .catch(() => {})
    .then(action);
  locks.set(key, task);
  try {
    return await task;
  } finally {
    if (locks.get(key) === task) locks.delete(key);
  }
}
function bucket(name: string) {
  if (!/^[a-zA-Z0-9-]{1,150}$/.test(name))
    throw new Error("Invalid storage folder.");
  return `${ROOT}/${name}`;
}
async function fileFor(path: string) {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(path),
  );
  return [...new Uint8Array(hash)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
async function index(name: string): Promise<Item[]> {
  const value = (await Preferences.get({ key: `ween.files.${name}` })).value;
  return value ? JSON.parse(value) : [];
}
async function exists(file: string, size: number) {
  try {
    return (await Filesystem.stat({ path: file, directory })).size === size;
  } catch {
    return false;
  }
}
function pathOf(value: string | Request) {
  return new URL(typeof value === "string" ? value : value.url, location.href)
    .pathname;
}
export async function blobBase64(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
export async function nativeCache(name: string) {
  const folder = bucket(name);
  return {
    async keys() {
      // Check files too; interrupted writes must not advertise missing pages as saved.
      const items = await index(name);
      const present = await Promise.all(
        items.map(async (item) =>
          (await exists(`${folder}/${item.file}`, item.size))
            ? new Request(new URL(item.path, location.href).href)
            : undefined,
        ),
      );
      return present.filter((item): item is Request => !!item);
    },
    async match(value: string | Request): Promise<Response | undefined> {
      const item = (await index(name)).find(
        (item) => item.path === pathOf(value),
      );
      if (!item || !(await exists(`${folder}/${item.file}`, item.size))) return;
      const { uri } = await Filesystem.getUri({
        path: `${folder}/${item.file}`,
        directory,
      });
      const response = await fetch(Capacitor.convertFileSrc(uri));
      if (!response.ok) return;
      return new Response(response.body, { headers: item.headers });
    },
    async source(value: string): Promise<string | undefined> {
      const item = (await index(name)).find(
        (item) => item.path === pathOf(value),
      );
      if (!item || !(await exists(`${folder}/${item.file}`, item.size))) return;
      const { uri } = await Filesystem.getUri({
        path: `${folder}/${item.file}`,
        directory,
      });
      return Capacitor.convertFileSrc(uri);
    },
    async put(value: string, response: Response) {
      const blob = await response.blob();
      if (!blob.size || blob.size > 32 * 1024 * 1024)
        throw new Error("This page exceeds the device saving limit.");
      const path = pathOf(value),
        file = await fileFor(path);
      await locked(name, async () => {
        // Unique file names make replacing metadata crash safe: old pages stay readable until commit.
        const extension =
          (
            {
              "image/webp": "webp",
              "image/jpeg": "jpg",
              "image/png": "png",
              "image/gif": "gif",
              "image/avif": "avif",
            } as Record<string, string>
          )[blob.type] || "bin";
        const filename = `${file}-${crypto.randomUUID()}.${extension}`;
        await Filesystem.writeFile({
          path: `${folder}/${filename}`,
          directory,
          data: await blobBase64(blob),
          recursive: true,
        });
        const items = await index(name);
        const old = items.find((item) => item.path === path);
        const next = items.filter((item) => item.path !== path);
        next.push({
          path,
          file: filename,
          headers: Object.fromEntries(response.headers),
          size: blob.size,
        });
        const removed =
          name === "ween-covers"
            ? next.splice(0, Math.max(0, next.length - 160))
            : [];
        try {
          await Preferences.set({
            key: `ween.files.${name}`,
            value: JSON.stringify(next),
          });
        } catch (error) {
          await Filesystem.deleteFile({
            path: `${folder}/${filename}`,
            directory,
          }).catch(() => {});
          throw error;
        }
        if (old)
          await Filesystem.deleteFile({
            path: `${folder}/${old.file}`,
            directory,
          }).catch(() => {});
        for (const item of removed)
          await Filesystem.deleteFile({
            path: `${folder}/${item.file}`,
            directory,
          }).catch(() => {});
      });
    },
  };
}
export async function deleteNativeCache(name: string) {
  await locked(name, async () => {
    await Preferences.remove({ key: `ween.files.${name}` });
    await Filesystem.rmdir({
      path: bucket(name),
      directory,
      recursive: true,
    }).catch(() => {});
  });
}
export async function nativeRecords<T extends { id: string }>(
  operation: "all" | "get" | "put" | "delete",
  value?: T | string,
): Promise<any> {
  const prefix = "ween.offline.";
  const id = typeof value === "string" ? value : value?.id;
  if (operation === "all") {
    const { keys } = await Preferences.keys();
    const records = await Promise.all(
      keys
        .filter((key) => key.startsWith(prefix))
        .map(async (key) => {
          const { value } = await Preferences.get({ key });
          return value ? JSON.parse(value) : undefined;
        }),
    );
    return records.filter(Boolean);
  }
  if (!id || !/^\d{1,10}$/.test(id))
    throw new Error("Invalid comic identifier.");
  const key = prefix + id;
  if (operation === "get") {
    const { value } = await Preferences.get({ key });
    return value ? JSON.parse(value) : undefined;
  }
  if (operation === "put")
    await Preferences.set({ key, value: JSON.stringify(value) });
  if (operation === "delete") await Preferences.remove({ key });
}
export async function nativePageSource(
  path: string,
): Promise<string | undefined> {
  const id = path.match(/^\/__offline\/(\d{1,10})\//)?.[1];
  if (!id) return;
  const record = await nativeRecords("get", id);
  return record
    ? (await nativeCache(record.cacheName)).source(path)
    : undefined;
}

// Small durable metadata snapshots. Downloaded pages live in separate, unbounded-by-LRU folders.
export async function readSnapshot(key: string) {
  try {
    const files = JSON.parse(
      (await Preferences.get({ key: "ween.snapshotIndex" })).value || "{}",
    );
    if (!files[key]) return;
    const { data } = await Filesystem.readFile({
      path: `${ROOT}/snapshots/${files[key]}`,
      directory,
      encoding: Encoding.UTF8,
    });
    return JSON.parse(String(data));
  } catch {
    return undefined; /* A damaged catalog cache must not prevent opening the library. */
  }
}
export async function writeSnapshot(key: string, data: unknown) {
  const value = JSON.stringify(data);
  if (value.length > 512 * 1024) return;
  await locked("snapshots", async () => {
    const files: Record<string, string> = JSON.parse(
      (await Preferences.get({ key: "ween.snapshotIndex" })).value || "{}",
    );
    const filename = crypto.randomUUID(),
      old = files[key],
      remove: string[] = old ? [old] : [];
    await Filesystem.writeFile({
      path: `${ROOT}/snapshots/${filename}`,
      directory,
      data: value,
      encoding: Encoding.UTF8,
      recursive: true,
    });
    delete files[key];
    files[key] = filename;
    while (Object.keys(files).length > 80) {
      const oldest = Object.keys(files)[0];
      remove.push(files[oldest]);
      delete files[oldest];
    }
    await Preferences.set({
      key: "ween.snapshotIndex",
      value: JSON.stringify(files),
    });
    for (const file of remove)
      await Filesystem.deleteFile({
        path: `${ROOT}/snapshots/${file}`,
        directory,
      }).catch(() => {});
  });
}
