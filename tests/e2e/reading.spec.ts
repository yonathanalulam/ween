import { test, expect } from "@playwright/test";
import { comic } from "../fixtures";
test("continues directly to the next story in an ordered reading list", async ({
  page,
}) => {
  const next = { ...comic, id: "43", title: "A Quiet Universe #2 (2026)" };
  await page.route("**/api/comics/43", (route) =>
    route.fulfill({ json: next }),
  );
  await page.addInitScript(
    ({ first, next }) => {
      const saved = (comic: typeof first) => ({
        comic,
        savedAt: Date.now(),
        page: 0,
        total: 3,
        updatedAt: 0,
        finished: false,
        bookmarked: true,
      });
      localStorage.setItem(
        "ween.library.v1",
        JSON.stringify({
          version: 1,
          comics: { "42": saved(first), "43": saved(next) },
          lists: [{ id: "weekend", name: "Weekend", ids: ["42", "43"] }],
        }),
      );
    },
    { first: comic, next },
  );
  await page.goto("/#read/42");
  await page
    .getByRole("spinbutton", { name: "Jump to page", exact: true })
    .fill("3");
  await page.getByRole("button", { name: "Next story", exact: true }).click();
  await expect(page.locator(".reader-heading")).toContainText(next.title);
  await expect(
    page.getByRole("img", { name: `Page 1 of ${next.title}`, exact: true }),
  ).toBeVisible();
});

test.beforeEach(async ({ page }) => {
  await page.route("**/api/catalog?**", async (route) => {
    const url = new URL(route.request().url());
    await route.fulfill({
      json: {
        items: url.searchParams.get("q") === "nothing" ? [] : [comic],
        hasMore: false,
      },
    });
  });
  await page.route("**/api/comics/42", (route) =>
    route.fulfill({ json: comic }),
  );
  await page.route("**/api/covers/**", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600"><rect width="400" height="600" fill="#384a43"/><circle cx="200" cy="220" r="100" fill="#ed6b24"/><text x="200" y="420" text-anchor="middle" fill="#edeedf" font-size="30">A QUIET UNIVERSE</text></svg>',
    }),
  );
  await page.route("**/api/reader", (route) =>
    route.fulfill({
      json: {
        id: "test-reader",
        state: "ready",
        progress: 100,
        pages: ["/api/pages/test/1", "/api/pages/test/2", "/api/pages/test/3"],
      },
    }),
  );
  await page.route("**/api/pages/test/**", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900"><rect width="600" height="900" fill="#edeedf"/><rect x="30" y="30" width="540" height="400" fill="#526747"/><rect x="30" y="460" width="540" height="410" fill="#c6531c"/></svg>',
    }),
  );
});

test("searches, bookmarks and persists the personal library", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: /a little less noise/i }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: `Bookmark ${comic.title}`, exact: true })
    .click();
  await page.goto("/#library");
  await expect(
    page.getByRole("button", { name: `Open ${comic.title}`, exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("button", {
      name: `Remove bookmark for ${comic.title}`,
      exact: true,
    }),
  ).toBeVisible();
  await page.goto("/#discover");
  await page
    .getByRole("textbox", { name: "Search comics", exact: true })
    .fill("nothing");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "No stories found", exact: true }),
  ).toBeVisible();
});

test("creates a list without losing input focus, adds a comic and opens it", async ({
  page,
}) => {
  await page.goto("/#lists");
  await page.getByRole("button", { name: "Create your first list" }).click();
  const name = page.getByRole("textbox", { name: "List name", exact: true });
  await name.pressSequentially("Sunday stories", { delay: 15 });
  await expect(name).toBeFocused();
  await page
    .getByRole("dialog", { name: "Create reading list", exact: true })
    .getByRole("button", { name: "Create reading list", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Sunday stories.", exact: true }),
  ).toBeVisible();
  await page.goto("/#comic/42");
  await page
    .getByRole("combobox", { name: "Add to reading list", exact: true })
    .selectOption({ label: "Sunday stories" });
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  await page.goto("/#lists");
  await page.reload();
  await page
    .locator(".reading-list")
    .filter({ hasText: "Sunday stories" })
    .click();
  await expect(page.locator(".list-issue")).toHaveCount(1);
});

test("reads, jumps pages, saves position and restores it", async ({ page }) => {
  await page.goto("/#read/42");
  await expect(
    page.getByRole("img", { name: `Page 1 of ${comic.title}`, exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await expect(
    page.getByRole("img", { name: `Page 2 of ${comic.title}`, exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close reader", exact: true }).click();
  await page.goto("/#read/42");
  await expect(
    page.getByRole("img", { name: `Page 2 of ${comic.title}`, exact: true }),
  ).toBeVisible();
  await page
    .getByRole("spinbutton", { name: "Jump to page", exact: true })
    .fill("3");
  await expect(
    page.getByRole("button", { name: "Finished", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Finished", exact: true }).click();
  await page.goto("/#library");
  await page.getByRole("button", { name: "Finished", exact: true }).click();
  await expect(
    page.getByRole("button", { name: `Open ${comic.title}`, exact: true }),
  ).toBeVisible();
});

test("supports dark mode, scroll reading and no horizontal layout overflow", async ({
  page,
}) => {
  await page.goto("/#settings");
  await page.getByRole("button", { name: "Olive", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page
    .getByRole("combobox", { name: "Reading mode", exact: true })
    .selectOption("scroll");
  await page.goto("/#read/42");
  await expect(page.locator(".reader-scroll img")).toHaveCount(3);
  await page.getByRole("button", { name: "Close reader", exact: true }).click();
  await page.goto("/#discover");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test("exports and imports a collection through Settings", async ({ page }) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: `Bookmark ${comic.title}`, exact: true })
    .click();
  await page.goto("/#settings");
  const downloadPromise = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Export library", exact: true })
    .click();
  const download = await downloadPromise;
  const file = await download.path();
  expect(file).toBeTruthy();
  await page.evaluate(() => localStorage.removeItem("ween.library.v1"));
  await page.reload();
  await page.locator("input[type=file]").setInputFiles(file!);
  await expect(page.getByRole("status")).toContainText("Library imported");
  await page.goto("/#library");
  await expect(
    page.getByRole("button", {
      name: `Remove bookmark for ${comic.title}`,
      exact: true,
    }),
  ).toBeVisible();
});

test("explains blocked reading copies and provides recovery choices", async ({
  page,
}) => {
  await page.route("**/api/reader", (route) =>
    route.fulfill({
      json: {
        id: "blocked",
        state: "error",
        progress: 0,
        error:
          "This host requires browser verification. Try another copy or open the source.",
      },
    }),
  );
  await page.goto("/#read/42");
  await expect(
    page.getByRole("heading", {
      name: "This copy needs a little help.",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("combobox", {
      name: "Try another reading copy",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Open source", exact: true }),
  ).toHaveAttribute("href", comic.sourceUrl);
});
