import fs from "node:fs";
import path from "node:path";
import yauzl from "yauzl";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import { createExtractorFromData } from "node-unrar-js";
import { normaliseImage } from "./images";

const MAX_PAGE = 32 * 1024 * 1024;
const MAX_TOTAL = 1024 * 1024 * 1024;
export function imageName(name: string) {
  return (
    /\.(jpe?g|png|webp|gif|avif)$/i.test(name) && !/(^|\/)__MACOSX\//.test(name)
  );
}
export function safeEntry(name: string) {
  return (
    !name.includes("\\") &&
    !name.startsWith("/") &&
    !name.split("/").includes("..") &&
    !/^[a-z]:/i.test(name)
  );
}
const natural = (a: string, b: string) =>
  a.localeCompare(b, "en", { numeric: true, sensitivity: "base" });
export async function extractArchive(
  file: string,
  directory: string,
): Promise<string[]> {
  await fs.promises.mkdir(directory, { recursive: true });
  const signature = Buffer.alloc(8);
  const handle = await fs.promises.open(file, "r");
  await handle.read(signature, 0, 8, 0);
  await handle.close();
  if (signature.subarray(0, 2).toString() === "PK") {
    return new Promise((resolve, reject) => {
      yauzl.open(
        file,
        { lazyEntries: true, validateEntrySizes: true },
        (error, zip) => {
          if (error || !zip) {
            reject(new Error("This ZIP could not be opened."));
            return;
          }
          let total = 0;
          let count = 0;
          const pages: { original: string; saved: string }[] = [];
          const fail = (error: Error) => {
            zip.close();
            reject(error);
          };
          zip.on("error", fail);
          zip.on("entry", (entry) => {
            if (!safeEntry(entry.fileName)) {
              fail(new Error("This archive contains an unsafe file path."));
              return;
            }
            if (!imageName(entry.fileName)) {
              zip.readEntry();
              return;
            }
            total += entry.uncompressedSize;
            count++;
            if (
              entry.uncompressedSize > MAX_PAGE ||
              total > MAX_TOTAL ||
              count > 1200 ||
              ((entry.externalFileAttributes >>> 16) & 0xf000) === 0xa000
            ) {
              fail(new Error("This archive exceeds the reader safety limits."));
              return;
            }
            if (entry.generalPurposeBitFlag & 1) {
              fail(
                new Error("Password-protected ZIP archives are not supported."),
              );
              return;
            }
            const saved = `${count}.webp`;
            const raw = path.join(directory, `${count}.raw`);
            zip.openReadStream(entry, (err, stream) => {
              if (err || !stream) {
                fail(err || new Error("Could not open this page."));
                return;
              }
              let bytes = 0;
              const limit = new Transform({
                transform(chunk, _, done) {
                  bytes += chunk.length;
                  done(
                    bytes > MAX_PAGE
                      ? new Error("Page exceeds the size limit.")
                      : null,
                    chunk,
                  );
                },
              });
              pipeline(stream, limit, fs.createWriteStream(raw))
                .then(async () => {
                  await fs.promises.writeFile(
                    path.join(directory, saved),
                    await normaliseImage(raw),
                  );
                  await fs.promises.unlink(raw);
                  pages.push({ original: entry.fileName, saved });
                  zip.readEntry();
                })
                .catch(fail);
            });
          });
          zip.on("end", () => {
            if (!pages.length) {
              reject(
                new Error("No readable images were found in this archive."),
              );
              return;
            }
            resolve(
              pages
                .sort((a, b) => natural(a.original, b.original))
                .map((p) => p.saved),
            );
          });
          zip.readEntry();
        },
      );
    });
  }
  if (signature.subarray(0, 4).toString() === "Rar!") {
    const buffer = await fs.promises.readFile(file);
    const data = buffer.buffer.slice(
      buffer.byteOffset,
      buffer.byteOffset + buffer.byteLength,
    ) as ArrayBuffer;
    const extractor = await createExtractorFromData({ data });
    const headers = [...extractor.getFileList().fileHeaders];
    const images = headers.filter(
      (h) => !h.flags.directory && imageName(h.name),
    );
    if (
      !images.length ||
      images.length > 1200 ||
      headers.some((h) => !safeEntry(h.name)) ||
      images.some((h) => h.unpSize > MAX_PAGE) ||
      images.reduce((n, h) => n + h.unpSize, 0) > MAX_TOTAL
    )
      throw new Error("This RAR is empty or exceeds the reader safety limits.");
    const result = extractor.extract({ files: images.map((h) => h.name) });
    const pages: { original: string; saved: string }[] = [];
    for (const item of result.files) {
      if (!item.extraction) continue;
      const saved = `${pages.length + 1}.webp`;
      if (item.extraction.length > MAX_PAGE)
        throw new Error("Page exceeds the size limit.");
      await fs.promises.writeFile(
        path.join(directory, saved),
        await normaliseImage(Buffer.from(item.extraction)),
      );
      pages.push({ original: item.fileHeader.name, saved });
    }
    return pages
      .sort((a, b) => natural(a.original, b.original))
      .map((p) => p.saved);
  }
  throw new Error(
    "This link did not return a CBZ or CBR comic. Try another copy, or open the source to find a direct link.",
  );
}
if (process.argv[2] === "--extract") {
  extractArchive(process.argv[3], process.argv[4])
    .then((pages) => process.send?.({ pages }))
    .catch((error) => {
      process.send?.({ error: error.message });
      process.exitCode = 1;
    });
}
