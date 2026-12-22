import { chromium, devices } from "@playwright/test";
import fs from "node:fs/promises";

await fs.mkdir("artifacts", { recursive: true });
const browser = await chromium.launch({
  channel: process.env.PLAYWRIGHT_CHANNEL || "chrome",
});
const errors = [];
const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
page.on("pageerror", (error) => errors.push(error.message));
await page.goto("http://127.0.0.1:3001", { waitUntil: "domcontentloaded" });
await page.locator(".comic-card").first().waitFor({ timeout: 60000 });
await page.waitForFunction(
  () =>
    [...document.querySelectorAll(".hero img")].some(
      (i) => i.complete && i.naturalWidth,
    ),
  { timeout: 30000 },
);
await page.screenshot({
  path: "artifacts/discover-desktop.png",
  fullPage: true,
});
const count = await page.locator(".comic-card").count();
await page.goto("http://127.0.0.1:3001/#read/414032");
await page.locator(".reader-page-image").waitFor({ timeout: 10000 });
await page.waitForFunction(
  () => document.querySelector(".reader-page-image")?.naturalWidth > 0,
);
await page.screenshot({ path: "artifacts/reader-desktop.png" });
await page.getByRole("button", { name: "Next page", exact: true }).click();
const pageAfterTurn = await page
  .getByRole("spinbutton", { name: "Jump to page" })
  .inputValue();
const mobile = await browser.newContext({
  ...devices["iPhone 13"],
  defaultBrowserType: undefined,
});
const phone = await mobile.newPage();
phone.on("pageerror", (error) => errors.push(error.message));
await phone.goto("http://127.0.0.1:3001");
await phone.locator(".comic-card").first().waitFor({ timeout: 60000 });
await phone.waitForFunction(
  () =>
    [...document.querySelectorAll(".hero img")].some(
      (i) => i.complete && i.naturalWidth,
    ),
  { timeout: 30000 },
);
await phone.screenshot({
  path: "artifacts/discover-iphone.png",
  fullPage: true,
});
const overflow = await phone.evaluate(
  () => document.documentElement.scrollWidth > innerWidth,
);
const icon = await browser.newPage({ viewport: { width: 192, height: 192 } });
await icon.setContent(
  "<style>html,body{margin:0;overflow:hidden}</style>" +
    (await fs.readFile("public/icon.svg", "utf8")),
);
await icon.screenshot({ path: "public/icon-192.png", omitBackground: true });
await icon.setViewportSize({ width: 512, height: 512 });
await icon.addStyleTag({ content: "svg{width:512px;height:512px}" });
await icon.screenshot({ path: "public/icon-512.png", omitBackground: true });
console.log(
  JSON.stringify({
    liveComics: count,
    realArchivePageAfterTurn: pageAfterTurn,
    mobileHorizontalOverflow: overflow,
    browserErrors: errors,
  }),
);
await browser.close();
