import fs from "node:fs/promises";
import sharp from "sharp";

sharp.cache(false);
sharp.concurrency(1);
/** Only bitmap signatures are passed to a decoder; SVG, HTML and PDFs are rejected. */
export function bitmapSignature(bytes: Buffer) {
  return (
    bytes
      .subarray(0, 8)
      .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
    (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) ||
    ["GIF87a", "GIF89a"].includes(bytes.subarray(0, 6).toString()) ||
    (bytes.subarray(0, 4).toString() === "RIFF" &&
      bytes.subarray(8, 12).toString() === "WEBP") ||
    (bytes.subarray(4, 8).toString() === "ftyp" &&
      /avif|avis/.test(bytes.subarray(8, 64).toString()))
  );
}
export async function normaliseImage(input: Buffer | string, cover = false) {
  let header: Buffer;
  if (typeof input === "string") {
    const file = await fs.open(input, "r");
    try {
      header = Buffer.alloc(64);
      await file.read(header, 0, 64, 0);
    } finally {
      await file.close();
    }
  } else header = input.subarray(0, 64);
  if (!bitmapSignature(header))
    throw new Error(
      "This copy contains an invalid or unsupported comic image.",
    );
  try {
    const result = await sharp(input, {
      limitInputPixels: cover ? 12_000_000 : 32_000_000,
      animated: false,
      failOn: "warning",
    })
      .rotate()
      .resize({
        width: cover ? 1000 : 2400,
        height: cover ? 1600 : 12000,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 90, effort: 3 })
      .toBuffer();
    if (result.length > 32 * 1024 * 1024)
      throw new Error("Image size limit exceeded.");
    return result;
  } catch {
    throw new Error(
      "This copy contains an invalid or unsupported comic image.",
    );
  }
}
