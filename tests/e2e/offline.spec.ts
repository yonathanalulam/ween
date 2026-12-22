import { test, expect } from "@playwright/test";
import { comic } from "../fixtures";

test.use({ baseURL: "http://127.0.0.1:3002", serviceWorkers: "allow" });
test("reads the free range-based CBZ pipeline and saves it for a cold offline launch", async ({
  page,
  context,
}) => {
  await context.addCookies([
    { name: "ween_test_browser", value: "1", url: "http://127.0.0.1:3002" },
  ]);
  let serverPreparations = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/api/reader")) serverPreparations++;
  });
  await page.goto("/#read/42");
  await expect(page.locator(".reader-page-image")).toBeVisible();
  await page.waitForFunction(
    () =>
      Boolean(
        document.querySelector<HTMLImageElement>(".reader-page-image")
          ?.naturalWidth,
      ),
    { timeout: 20000 },
  );
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await page
    .getByRole("button", { name: "Reader options", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Keep on this device", exact: true })
    .click();
  await expect(page.locator(".reader-heading")).toContainText(
    "READING FROM THIS DEVICE",
    { timeout: 20000 },
  );
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await context.setOffline(true);
  await page.reload();
  await expect(
    page.getByRole("img", { name: `Page 2 of ${comic.title}`, exact: true }),
  ).toBeVisible();
  await page.waitForFunction(() =>
    Boolean(
      document.querySelector<HTMLImageElement>(".reader-page-image")
        ?.naturalWidth,
    ),
  );
  expect(serverPreparations).toBe(0);
  await context.setOffline(false);
});
test("pauses a device download and resumes without fetching already-saved pages again", async ({
  page,
}) => {
  let firstPageFetches = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/api/pages/slow/1.png")) firstPageFetches++;
  });
  await page.goto("/#comic/99");
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await page
    .getByRole("button", { name: "Keep on this device", exact: true })
    .click();
  await expect(page.locator(".offline-saving")).toContainText("1 / 3");
  await page
    .getByRole("button", { name: "Pause offline download", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Resume device download", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Resume device download", exact: true })
    .click();
  await expect(page.locator(".offline-complete")).toBeVisible();
  expect(firstPageFetches).toBe(1);
});
async function installed(page: import("@playwright/test").Page) {
  await page.goto("/#comic/42");
  await page.waitForFunction(
    () => Boolean(navigator.serviceWorker.controller),
    { timeout: 30000 },
  );
}
test("keeps a whole comic, cold opens offline, and restores progress without the server", async ({
  page,
  context,
}) => {
  await installed(page);
  await page
    .getByRole("button", { name: "Keep on this device", exact: true })
    .click();
  await expect(page.locator(".offline-complete")).toContainText(
    "Kept on this device",
  );
  await page.getByRole("button", { name: "Read now", exact: true }).click();
  await expect(page.locator(".reader-heading")).toContainText(
    "READING FROM THIS DEVICE",
  );
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await expect(
    page.getByRole("img", { name: `Page 2 of ${comic.title}`, exact: true }),
  ).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  await expect(
    page.getByRole("img", { name: `Page 2 of ${comic.title}`, exact: true }),
  ).toBeVisible();
  await page.waitForFunction(
    () =>
      document.querySelector<HTMLImageElement>(".reader-page-image")
        ?.naturalWidth === 1,
  );
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await expect(
    page.getByRole("img", { name: `Page 3 of ${comic.title}`, exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close reader", exact: true }).click();
  const cold = await context.newPage();
  await cold.goto("/#library");
  await cold.getByRole("button", { name: "On device", exact: true }).click();
  await expect(cold.locator(".device-badge")).toContainText("ON DEVICE");
  await context.setOffline(false);
});

test("stores page bookmarks, removes only the offline files and retains progress", async ({
  page,
}) => {
  await installed(page);
  await page
    .getByRole("button", { name: "Keep on this device", exact: true })
    .click();
  await expect(page.locator(".offline-complete")).toBeVisible();
  await page.getByRole("button", { name: "Read now", exact: true }).click();
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await page
    .getByRole("button", { name: "Bookmark this page", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Reader options", exact: true })
    .click();
  await page
    .getByRole("combobox", { name: "Jump to bookmarked page", exact: true })
    .selectOption("1");
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await page.getByRole("button", { name: "Close reader", exact: true }).click();
  await page.goto("/#settings");
  page.once("dialog", (dialog) => dialog.accept());
  await page
    .getByRole("button", {
      name: `Remove download of ${comic.title}`,
      exact: true,
    })
    .click();
  await expect(page.locator(".device-comic")).toHaveCount(0);
  const saved = await page.evaluate(
    () => JSON.parse(localStorage.getItem("ween.library.v1")!).comics["42"],
  );
  expect(saved.page).toBe(1);
  expect(saved.pageBookmarks).toEqual([1]);
});

test("detects missing downloaded pages, resumes safely, and can automatically keep opened comics", async ({
  page,
}) => {
  await page.goto("/#settings");
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await page.getByRole("checkbox", { name: /Keep opened comics/ }).check();
  await page.goto("/#read/42");
  await expect(page.locator(".reader-heading")).toContainText(
    "READING FROM THIS DEVICE",
    { timeout: 20000 },
  );
  await page.getByRole("button", { name: "Close reader", exact: true }).click();
  await page.evaluate(async () => {
    const names = (await caches.keys()).filter((name) =>
      name.startsWith("ween-comic-"),
    );
    const cache = await caches.open(names[0]);
    const page = (await cache.keys()).find((request) =>
      new URL(request.url).pathname.endsWith("/page/1"),
    )!;
    await cache.delete(page);
  });
  await page.goto("/#comic/42");
  await expect(
    page.getByRole("button", { name: "Resume device download", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Resume device download", exact: true })
    .click();
  await expect(page.locator(".offline-complete")).toBeVisible();
});

test("keeps the Midnight palette after reloading the Home Screen shell", async ({
  page,
}) => {
  await page.goto("/#settings");
  await page.getByRole("button", { name: "Midnight", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "midnight");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "midnight");
  await expect(page.locator(".theme-options button")).toHaveCount(4);
  await expect(page.locator(".note-spark, .art-star")).toHaveCount(0);
});
