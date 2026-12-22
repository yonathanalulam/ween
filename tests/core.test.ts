import { describe, it, expect } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { extractArchive, safeEntry } from "../server/extract";
import sharp from "sharp";
import { normaliseImage } from "../server/images";
import { isPublicAddress, checkedUrl, remote } from "../server/network";
import { parsePost } from "../server/source";
import { mergeLibraries, validateLibrary, entry } from "../src/library";
import { comic, pixel, zipFile } from "./fixtures";

describe("server-side reading", () => {
  it("extracts only images in natural page order without using archive paths", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "ween-extract-"));
    try {
      const file = path.join(dir, "comic.cbz");
      await fs.writeFile(
        file,
        zipFile([
          { name: "pages/10.png", data: pixel },
          { name: "pages/2.png", data: pixel },
          { name: "ComicInfo.xml", data: Buffer.from("<ComicInfo/>") },
        ]),
      );
      const pages = await extractArchive(file, path.join(dir, "pages"));
      expect(pages).toEqual(["2.webp", "1.webp"]);
      expect(
        (
          await sharp(
            await fs.readFile(path.join(dir, "pages", pages[0])),
          ).metadata()
        ).format,
      ).toBe("webp");
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
  it("rejects path traversal archives", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "ween-extract-"));
    try {
      const file = path.join(dir, "bad.zip");
      await fs.writeFile(
        file,
        zipFile([{ name: "../escape.png", data: pixel }]),
      );
      await expect(
        extractArchive(file, path.join(dir, "pages")),
      ).rejects.toThrow();
      expect(safeEntry("C:/escape.png")).toBe(false);
      expect(safeEntry("pages\\escape.png")).toBe(false);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
  it("rejects oversized decompressed pages and HTML instead of archives", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "ween-extract-"));
    try {
      const file = path.join(dir, "large.zip");
      await fs.writeFile(
        file,
        zipFile([{ name: "1.png", data: pixel, size: 64 * 1024 * 1024 }]),
      );
      await expect(
        extractArchive(file, path.join(dir, "pages")),
      ).rejects.toThrow();
      await fs.writeFile(file, "<html>host verification</html>");
      await expect(
        extractArchive(file, path.join(dir, "pages")),
      ).rejects.toThrow("did not return a CBZ or CBR");
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
  it("blocks private-network fetches including IPv4-mapped IPv6", async () => {
    for (const ip of [
      "127.0.0.1",
      "10.0.0.1",
      "169.254.169.254",
      "192.168.1.1",
      "::1",
      "::ffff:127.0.0.1",
      "fc00::1",
    ])
      expect(isPublicAddress(ip)).toBe(false);
    expect(isPublicAddress("1.1.1.1")).toBe(true);
    expect(() => checkedUrl("file:///etc/passwd")).toThrow();
    expect(() => checkedUrl("http://user:password@example.com")).toThrow();
    await expect(remote("http://127.0.0.1")).rejects.toThrow();
  });
});
describe("catalog and personal collection", () => {
  it("parses real WordPress-shaped posts, entities, source links, and reading copies", () => {
    const result = parsePost({
      id: 42,
      title: { rendered: "Batman &#8211; A Story (2026)" },
      date: "2026-12-21",
      link: "https://getcomics.org/dc/story/",
      content: {
        rendered:
          '<h2>The Story</h2><p>A sufficiently long description of a story about an unfamiliar world and its people.</p><p>Language : English | Size : 25 MB</p><a href="https://files.example.com/comic.cbz">DOWNLOAD NOW</a><a href="https://reader.example.com/comic">READ ONLINE</a><a href="javascript:alert(1)">DOWNLOAD NOW</a>',
      },
      jetpack_featured_media_url: "https://getcomics.org/cover.jpg",
    });
    expect(result.title).toBe("Batman – A Story (2026)");
    expect(result.publisher).toBe("DC");
    expect(result.links).toHaveLength(1);
    expect(result.size).toBe("25 MB");
    expect(result.readOnline).toBe("https://reader.example.com/comic");
  });
  it("validates backups and merges bookmarks, latest progress and list contents without mutation", () => {
    const old = {
      ...entry(comic),
      bookmarked: true,
      page: 4,
      total: 20,
      updatedAt: 200,
    };
    const current = {
      version: 1 as const,
      comics: { "42": old },
      lists: [{ id: "weekend", name: "Weekend", ids: ["42"] }],
    };
    const imported = validateLibrary({
      ...current,
      comics: { "42": { ...old, page: 1, updatedAt: 100, bookmarked: false } },
    });
    const merged = mergeLibraries(current, imported);
    expect(merged.comics["42"].page).toBe(4);
    expect(merged.comics["42"].bookmarked).toBe(true);
    expect(merged.lists[0].ids).toEqual(["42"]);
    expect(current.lists[0]).not.toBe(merged.lists[0]);
    expect(() =>
      validateLibrary({
        ...current,
        comics: {
          "42": {
            ...old,
            comic: { ...comic, sourceUrl: "javascript:alert(1)" },
          },
        },
      }),
    ).toThrow();
    expect(() =>
      validateLibrary({ ...current, comics: { "42": { ...old, page: -1 } } }),
    ).toThrow();
  });
});
