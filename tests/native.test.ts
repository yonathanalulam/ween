import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { pixel, zipFile } from "./fixtures";
const mock = vi.hoisted(() => ({
  preferences: new Map<string, string>(),
  files: new Map<string, string>(),
  get: vi.fn(),
  listeners: new Map<string, (state: any) => void>(),
  failManifest: false,
}));
vi.mock("@capacitor/core", () => ({
  Capacitor: {
    isNativePlatform: () => true,
    convertFileSrc: (uri: string) =>
      uri.replace("file://", "https://local.test/"),
  },
  registerPlugin: () => ({
    storage: async () => ({ available: 1000000 }),
    reading: async () => {},
  }),
  CapacitorHttp: { get: mock.get },
}));
vi.mock("@capacitor/preferences", () => ({
  Preferences: {
    get: async ({ key }: any) => ({ value: mock.preferences.get(key) ?? null }),
    set: async ({ key, value }: any) => {
      if (mock.failManifest && key.startsWith("ween.files."))
        throw new Error("Disk full");
      mock.preferences.set(key, value);
    },
    keys: async () => ({ keys: [...mock.preferences.keys()] }),
    remove: async ({ key }: any) => {
      mock.preferences.delete(key);
    },
  },
}));
vi.mock("@capacitor/filesystem", () => ({
  Directory: { LibraryNoCloud: "private", Cache: "cache" },
  Encoding: { UTF8: "utf8" },
  Filesystem: {
    stat: async ({ path }: any) => {
      if (!mock.files.has(path)) throw new Error("Missing file");
      return { size: Buffer.from(mock.files.get(path)!, "base64").length };
    },
    getUri: async ({ path }: any) => ({ uri: `file://${path}` }),
    writeFile: async ({ path, data }: any) => {
      mock.files.set(path, data);
      return { uri: `file://${path}` };
    },
    readFile: async ({ path }: any) => ({ data: mock.files.get(path) }),
    deleteFile: async ({ path }: any) => {
      mock.files.delete(path);
    },
    rmdir: async ({ path }: any) => {
      for (const key of mock.files.keys())
        if (key.startsWith(path + "/")) mock.files.delete(key);
    },
  },
}));
vi.mock("@capacitor/app", () => ({
  App: {
    addListener: async (name: string, listener: any) => {
      mock.listeners.set(name, listener);
    },
  },
}));
vi.mock("@capacitor/browser", () => ({ Browser: { open: vi.fn() } }));
vi.mock("@capacitor/share", () => ({ Share: { share: vi.fn() } }));

beforeEach(() => {
  mock.preferences.clear();
  mock.files.clear();
  mock.get.mockReset();
  mock.failManifest = false;
  vi.stubGlobal("location", {
    href: "https://local.test/",
    hash: "",
    origin: "https://local.test",
  });
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("addEventListener", vi.fn());
  vi.stubGlobal("document", {
    documentElement: { classList: { add: vi.fn() } },
    addEventListener: vi.fn(),
  });
  const local = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => local.get(key) ?? null,
    setItem: (key: string, value: string) => local.set(key, value),
  });
  vi.stubGlobal(
    "FileReader",
    class {
      result = "";
      onload = () => {};
      onerror = () => {};
      readAsDataURL(blob: Blob) {
        void blob.arrayBuffer().then((data) => {
          this.result = `data:${blob.type};base64,${Buffer.from(data).toString("base64")}`;
          this.onload();
        });
      }
    },
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async (uri: string) =>
        new Response(
          Buffer.from(
            mock.files.get(uri.replace("https://local.test/", "")) || "",
            "base64",
          ),
        ),
    ),
  );
});
afterEach(() => vi.unstubAllGlobals());

it("keeps page files and manifests across cache instances and concurrent writes", async () => {
  const { nativeCache } = await import("../src/native-cache");
  const cache = await nativeCache("ween-comic-42-test");
  await Promise.all(
    [0, 1].map((i) =>
      cache.put(
        `/__offline/42/token/page/${i}`,
        new Response(`page ${i}`, {
          headers: { "Content-Type": "image/webp", "Content-Length": "6" },
        }),
      ),
    ),
  );
  const reopened = await nativeCache("ween-comic-42-test");
  expect(await reopened.keys()).toHaveLength(2);
  expect(
    await (await reopened.match("/__offline/42/token/page/1"))?.text(),
  ).toBe("page 1");
  expect(await reopened.source("/__offline/42/token/page/0")).toContain(
    "https://local.test/ween/",
  );
});

it("detects missing and truncated files instead of reporting an incomplete comic ready", async () => {
  const { nativeCache } = await import("../src/native-cache");
  const cache = await nativeCache("ween-comic-42-damaged");
  await cache.put("/__offline/42/token/page/0", new Response("complete page"));
  const key = [...mock.files.keys()][0];
  mock.files.set(key, Buffer.from("short").toString("base64"));
  expect(await cache.keys()).toHaveLength(0);
  expect(await cache.source("/__offline/42/token/page/0")).toBeUndefined();
  mock.files.delete(key);
  expect(await cache.match("/__offline/42/token/page/0")).toBeUndefined();
});

it("preserves committed pages if replacement metadata cannot be saved", async () => {
  const { nativeCache } = await import("../src/native-cache");
  const cache = await nativeCache("ween-comic-42-atomic");
  await cache.put("/__offline/42/token/page/0", new Response("original"));
  mock.failManifest = true;
  await expect(
    cache.put("/__offline/42/token/page/0", new Response("replacement")),
  ).rejects.toThrow("Disk full");
  expect(await (await cache.match("/__offline/42/token/page/0"))?.text()).toBe(
    "original",
  );
});

it("deletes only downloaded files and preserves reading progress and library settings", async () => {
  const { nativeCache, deleteNativeCache, nativeRecords } =
    await import("../src/native-cache");
  mock.preferences.set("ween.library.v1", '{"page":17}');
  await nativeRecords("put", {
    id: "42",
    state: "ready",
    pages: ["/__offline/42/token/page/0"],
  });
  await (
    await nativeCache("ween-comic-42-delete")
  ).put("/__offline/42/token/page/0", new Response("image"));
  await deleteNativeCache("ween-comic-42-delete");
  await nativeRecords("delete", "42");
  expect(mock.files.size).toBe(0);
  expect(await nativeRecords("all")).toEqual([]);
  expect(mock.preferences.get("ween.library.v1")).toBe('{"page":17}');
});

it("restores durable preferences and the reading screen before mounting the interface", async () => {
  mock.preferences.set("ween.library.v1", '{"page":17}');
  mock.preferences.set("ween.route", "read/42");
  const { initializeNative, saveSetting, flushSettings } =
    await import("../src/native");
  await initializeNative();
  expect(localStorage.getItem("ween.library.v1")).toBe('{"page":17}');
  expect(location.hash).toBe("read/42");
  saveSetting("ween.library.v1", '{"page":18}');
  saveSetting("ween.library.v1", '{"page":19}');
  await flushSettings();
  expect(mock.preferences.get("ween.library.v1")).toBe('{"page":19}');
});

it("preserves native progress when WebView storage is unavailable", async () => {
  mock.preferences.set("ween.library.v1", '{"page":24}');
  vi.stubGlobal("localStorage", {
    getItem: () => {
      throw new Error("Unavailable");
    },
    setItem: () => {
      throw new Error("Full");
    },
  });
  const { initializeNative, readSetting, saveSetting, flushSettings } =
    await import("../src/native");
  await initializeNative();
  expect(readSetting("ween.library.v1")).toBe('{"page":24}');
  saveSetting("ween.library.v1", '{"page":25}');
  await flushSettings();
  expect(mock.preferences.get("ween.library.v1")).toBe('{"page":25}');
});

it("uses the native HTTPS bridge for bounded archive ranges and rejects unrelated requests", async () => {
  mock.get.mockResolvedValue({
    status: 206,
    data: Buffer.from("PK archive").toString("base64"),
    headers: {
      "content-type": "application/octet-stream",
      "content-range": "bytes 0-9/1000",
    },
  });
  const { readingFetch } = await import("../src/network");
  const response = await readingFetch("/api/archive/42?copy=0", {
    headers: { Range: "bytes=0-9" },
  });
  expect(await response.text()).toBe("PK archive");
  expect(mock.get.mock.calls[0][0]).toMatchObject({
    url: "https://readween.pages.dev/api/archive/42?copy=0",
    headers: { range: "bytes=0-9" },
    disableRedirects: true,
  });
  await expect(
    readingFetch("/api/reader", { method: "POST" }),
  ).rejects.toThrow();
  await expect(readingFetch("/api/../../not-allowed")).rejects.toThrow();
});

it("opens the last saved catalog immediately while refreshing separately", async () => {
  const { nativeJSON } = await import("../src/network");
  const { writeSnapshot } = await import("../src/native-cache");
  await writeSnapshot("/api/catalog", { items: [{ id: "42" }] });
  mock.get.mockRejectedValue(new Error("Offline"));
  expect(await nativeJSON("/api/catalog")).toEqual({ items: [{ id: "42" }] });
});

it("indexes imported CBZs with the same archive safety checks and stable resume key", async () => {
  const { prepareLocalArchive, releaseBrowserJob } =
    await import("../src/archive");
  const bytes = zipFile([
    { name: "10.png", data: pixel },
    { name: "2.png", data: pixel },
  ]);
  const file = new File([bytes], "personal.cbz");
  const first = await prepareLocalArchive(file),
    second = await prepareLocalArchive(file);
  expect(first.pages).toHaveLength(2);
  expect(first.sourceKey).toBe(second.sourceKey);
  await expect(
    prepareLocalArchive(new File(["not an archive"], "fake.cbz")),
  ).rejects.toThrow();
  releaseBrowserJob(first.id);
  releaseBrowserJob(second.id);
});
