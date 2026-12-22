import { it, expect, vi } from "vitest";
import { safeUpstream, edgeHeaders } from "../edge/app";
import { bitmapSize, zipDirectory } from "../src/archive";
import { zipFile, pixel } from "./fixtures";
import { normaliseImage } from "../server/images";
import { publicHandler, FreeRateLimiter } from "../edge/public-handler";
it("serves public pages and health without requiring credentials while retaining security headers", async () => {
  const cache = {} as Cache;
  const page = await publicHandler(
    new Request("https://readween.pages.dev/"),
    cache,
    async () =>
      new Response("<html>Ween</html>", {
        headers: { "Content-Type": "text/html" },
      }),
  );
  expect(page.status).toBe(200);
  expect(await page.text()).toContain("Ween");
  expect(page.headers.get("permissions-policy")).toContain("camera=()");
  expect(page.headers.get("x-frame-options")).toBe("DENY");
  const health = await publicHandler(
    new Request("https://readween.pages.dev/api/health"),
    cache,
    async () => new Response(),
  );
  expect(health.status).toBe(200);
  expect(await health.json()).toEqual({ ok: true, mode: "free" });
});
it("rejects uploads, cross-site API use, and excessive per-client traffic", async () => {
  const cache = {} as Cache,
    next = async () => new Response();
  const upload = await publicHandler(
    new Request("https://readween.pages.dev/api/reader", {
      method: "POST",
      body: "file",
    }),
    cache,
    next,
  );
  expect(upload.status).toBe(405);
  const crossSite = await publicHandler(
    new Request("https://readween.pages.dev/api/archive/42", {
      headers: { "sec-fetch-site": "cross-site" },
    }),
    cache,
    next,
  );
  expect(crossSite.status).toBe(403);
  const limiter = new FreeRateLimiter(),
    request = new Request("https://readween.pages.dev/api/archive/42", {
      headers: { "cf-connecting-ip": "192.0.2.1" },
    });
  for (let i = 0; i < 480; i++) expect(limiter.allow(request, 0)).toBe(true);
  expect(limiter.allow(request, 0)).toBe(false);
  expect(limiter.allow(request, 60000)).toBe(true);
  const other = new Request("https://readween.pages.dev/api/archive/42", {
    headers: { "cf-connecting-ip": "192.0.2.2" },
  });
  expect(limiter.allow(other, 0)).toBe(true);
});
it("allows only specific comic hosts and blocks arbitrary, private and credential-bearing URLs", () => {
  for (const url of [
    "http://127.0.0.1/file",
    "http://169.254.169.254/metadata",
    "https://example.com/file",
    "https://getcomics.org.attacker.test/file",
    "https://user:pass@getcomics.org/file",
  ])
    expect(() => safeUpstream(url)).toThrow();
  expect(safeUpstream("https://fs3.comicfiles.ru/file.cbz").hostname).toBe(
    "fs3.comicfiles.ru",
  );
  expect(edgeHeaders["Permissions-Policy"]).toContain("camera=()");
  expect(edgeHeaders["Content-Security-Policy"]).toContain(
    "connect-src 'self'",
  );
});
it("validates image dimensions before browser decoding and rejects scripts disguised as images", async () => {
  expect(bitmapSize(pixel)).toEqual({ width: 1, height: 1 });
  expect(() =>
    bitmapSize(new TextEncoder().encode('<svg onload="alert(1)"/>')),
  ).toThrow();
  await expect(
    normaliseImage(Buffer.from("<html><script>alert(1)</script></html>")),
  ).rejects.toThrow("invalid");
  expect((await normaliseImage(pixel)).length).toBeGreaterThan(0);
});
it("checks the complete central-directory bounds before selecting naturally ordered pages", () => {
  const bytes = zipFile([
    { name: "10.png", data: pixel },
    { name: "2.png", data: pixel },
  ]);
  const end = bytes.length - 22,
    offset = bytes.readUInt32LE(end + 16),
    length = bytes.readUInt32LE(end + 12);
  const directory = bytes.subarray(offset, offset + length);
  expect(zipDirectory(directory, 2).map((e) => e.name)).toEqual([
    "2.png",
    "10.png",
  ]);
  expect(() => zipDirectory(directory.subarray(0, 20), 2)).toThrow();
  expect(() => zipDirectory(directory, 1201)).toThrow();
});
