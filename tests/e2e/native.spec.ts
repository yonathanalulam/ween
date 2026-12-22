import { test, expect } from "@playwright/test";
import { pixel, zipFile } from "../fixtures";

test.use({ baseURL: "http://127.0.0.1:3003" });
test.beforeEach(async ({ page, context }) => {
  await context.addCookies([
    { name: "ween_test_browser", value: "1", url: "http://127.0.0.1:3003" },
  ]);
  await page.route("**/__nativefile/**", async (route) => {
    const path = decodeURIComponent(
      new URL(route.request().url()).pathname.slice("/__nativefile/".length),
    );
    const data = await page.evaluate(
      (path) =>
        JSON.parse(localStorage.getItem("test.native.files") || "{}")[path],
      path,
    );
    await route.fulfill({
      status: data ? 200 : 404,
      contentType: "application/octet-stream",
      body: data ? Buffer.from(data, "base64") : "Missing file",
    });
  });
  // Exercise the production Capacitor adapters. Only the OS plugin boundary is emulated.
  await page.addInitScript(() => {
    const win = window as any;
    win.CapacitorCustomPlatform = { name: "ios" };
    const read = (key: string) =>
      JSON.parse(localStorage.getItem(`test.native.${key}`) || "{}");
    const write = (key: string, value: unknown) =>
      localStorage.setItem(`test.native.${key}`, JSON.stringify(value));
    const methods: Record<string, string[]> = {
      Preferences: ["get", "set", "remove", "keys"],
      Filesystem: [
        "stat",
        "getUri",
        "readFile",
        "writeFile",
        "deleteFile",
        "rmdir",
      ],
      WeenDevice: ["storage", "reading", "fullscreen"],
      CapacitorHttp: ["get"],
      App: ["addListener", "removeListener"],
      Browser: ["open"],
      Share: ["share"],
    };
    win.Capacitor = {
      PluginHeaders: Object.entries(methods).map(([name, methods]) => ({
        name,
        methods: methods.map((name) => ({ name, rtype: "promise" })),
      })),
      convertFileSrc: (uri: string) => {
        return `${location.origin}/__nativefile/${encodeURIComponent(uri.replace("file://", ""))}`;
      },
      nativePromise: async (plugin: string, method: string, options: any) => {
        if (plugin === "Preferences") {
          const values = read("prefs");
          if (method === "get") return { value: values[options.key] ?? null };
          if (method === "keys") return { keys: Object.keys(values) };
          if (method === "set") values[options.key] = options.value;
          if (method === "remove") delete values[options.key];
          write("prefs", values);
          return {};
        }
        if (plugin === "Filesystem") {
          const files = read("files");
          if (method === "stat") {
            if (!files[options.path]) throw new Error("Missing file");
            return { size: atob(files[options.path]).length };
          }
          if (method === "getUri") return { uri: `file://${options.path}` };
          if (method === "readFile") return { data: files[options.path] };
          if (method === "writeFile") files[options.path] = options.data;
          if (method === "deleteFile") delete files[options.path];
          if (method === "rmdir")
            for (const key of Object.keys(files))
              if (key.startsWith(options.path + "/")) delete files[key];
          write("files", files);
          return { uri: `file://${options.path}` };
        }
        if (plugin === "CapacitorHttp") {
          if (localStorage.getItem("test.native.offline"))
            throw new Error("Airplane mode");
          const url = new URL(options.url);
          const response = await fetch(url.pathname + url.search, {
            headers: options.headers,
          });
          let data;
          if (
            options.responseType === "arraybuffer" &&
            !response.headers.get("content-type")?.includes("json")
          ) {
            const bytes = new Uint8Array(await response.arrayBuffer());
            data = btoa(
              Array.from(bytes, (b) => String.fromCharCode(b)).join(""),
            );
          } else data = await response.json();
          return {
            data,
            headers: Object.fromEntries(response.headers),
            status: response.status,
          };
        }
        if (plugin === "WeenDevice" && method === "storage")
          return { available: 1024 ** 3 };
        return {};
      },
    };
  });
});

test("native app keeps opened comics, cold restores its page without network or browser data", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/#read/42");
  await expect(page.locator(".reader-page-image")).toBeVisible();
  await expect(page.locator(".reader-heading")).toContainText(
    "READING FROM THIS DEVICE",
    { timeout: 20000 },
  );
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await expect(
    page.getByRole("spinbutton", { name: "Jump to page" }),
  ).toHaveValue("2");
  await expect
    .poll(() =>
      page.evaluate(() => {
        const prefs = JSON.parse(
          localStorage.getItem("test.native.prefs") || "{}",
        );
        return JSON.parse(prefs["ween.library.v1"] || "{}").comics?.["42"]
          ?.page;
      }),
    )
    .toBe(1);
  await page.evaluate(() => {
    localStorage.removeItem("ween.library.v1");
    localStorage.removeItem("ween.preferences");
    localStorage.removeItem("ween.route");
    localStorage.setItem("test.native.offline", "1");
  });
  let apiRequests = 0;
  await page.route("**/api/**", (route) => {
    apiRequests++;
    return route.abort();
  });
  await page.goto("/");
  await expect(
    page.getByRole("spinbutton", { name: "Jump to page" }),
  ).toHaveValue("2");
  await page.waitForFunction(
    () =>
      (document.querySelector(".reader-page-image") as HTMLImageElement)
        ?.naturalWidth > 0,
  );
  expect(apiRequests).toBe(0);
  expect(errors).toEqual([]);
});

test("native downloads and library survive reopening while deleted pages are detected", async ({
  page,
}) => {
  await page.goto("/#read/42");
  await expect(page.locator(".reader-heading")).toContainText(
    "READING FROM THIS DEVICE",
    { timeout: 20000 },
  );
  await page.evaluate(() => {
    const files = JSON.parse(localStorage.getItem("test.native.files") || "{}");
    const key = Object.keys(files).find((key) =>
      key.includes("ween-comic-42-"),
    )!;
    delete files[key];
    localStorage.setItem("test.native.files", JSON.stringify(files));
    localStorage.setItem("test.native.offline", "1");
  });
  await page.goto("/#settings");
  await page.reload();
  await expect(page.locator(".device-comic")).toContainText("Paused");
  await expect(
    page.getByText("Saved in the app’s private files"),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Protect device downloads" }),
  ).toHaveCount(0);
});

test("imports a personal CBZ from Files, saves its pages, and reads it without a source API", async ({
  page,
}) => {
  await page.goto("/#settings");
  await page.getByLabel("Choose a comic archive").setInputFiles({
    name: "My comic.cbz",
    mimeType: "application/zip",
    buffer: zipFile([
      { name: "2.png", data: pixel },
      { name: "1.png", data: pixel },
    ]),
  });
  await expect(page.locator(".reader-heading")).toContainText("My comic", {
    timeout: 20000,
  });
  await expect(page.locator(".reader-heading")).toContainText(
    "READING FROM THIS DEVICE",
  );
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await expect(
    page.getByRole("spinbutton", { name: "Jump to page" }),
  ).toHaveValue("2");
  await page.evaluate(() => localStorage.setItem("test.native.offline", "1"));
  await page.reload();
  await expect(
    page.getByRole("spinbutton", { name: "Jump to page" }),
  ).toHaveValue("2");
  await page.waitForFunction(
    () =>
      (document.querySelector(".reader-page-image") as HTMLImageElement)
        ?.naturalWidth > 0,
  );
});
