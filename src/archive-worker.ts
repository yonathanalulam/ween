import { inflateSync } from "fflate";
import { createExtractorFromData } from "node-unrar-js/esm/index.esm.js";
import wasmURL from "node-unrar-js/esm/js/unrar.wasm?url";
let rar: Awaited<ReturnType<typeof createExtractorFromData>> | undefined;
function crc32(data: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let i = 0; i < 8; i++)
      crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
self.onmessage = async (event: MessageEvent) => {
  const { id, type, data, size, crc, name } = event.data;
  try {
    if (type === "inflate" || type === "stored") {
      if (size > 32 * 1024 * 1024 || size < 0)
        throw new Error("Page exceeds the reading limit.");
      const page =
        type === "stored"
          ? new Uint8Array(data)
          : inflateSync(new Uint8Array(data), { out: new Uint8Array(size) });
      if (page.length !== size || crc32(page) !== crc)
        throw new Error("This page is damaged. Choose another copy.");
      self.postMessage({ id, data: page.buffer }, { transfer: [page.buffer] });
    } else if (type === "rar-init") {
      rar = await createExtractorFromData({
        data,
        wasmBinary: await (await fetch(wasmURL)).arrayBuffer(),
      });
      const entries = [...rar.getFileList().fileHeaders].filter(
        (h) => !h.flags.directory && /\.(jpe?g|png|webp|gif)$/i.test(h.name),
      );
      if (
        !entries.length ||
        entries.length > 1200 ||
        entries.some(
          (h) => h.unpSize > 32 * 1024 * 1024 || h.flags.encrypted,
        ) ||
        entries.reduce((n, h) => n + h.unpSize, 0) > 1024 ** 3
      )
        throw new Error(
          "This RAR exceeds the browser reading limits or needs a password.",
        );
      self.postMessage({
        id,
        entries: entries
          .map((h) => h.name)
          .sort((a, b) => a.localeCompare(b, "en", { numeric: true })),
      });
    } else if (type === "rar-page") {
      if (!rar) throw new Error("Reopen this comic.");
      const file = [...rar.extract({ files: [name] }).files][0];
      if (!file?.extraction || file.extraction.length > 32 * 1024 * 1024)
        throw new Error("This page could not be unpacked.");
      const copy = new Uint8Array(file.extraction);
      self.postMessage({ id, data: copy.buffer }, { transfer: [copy.buffer] });
    }
  } catch (error) {
    self.postMessage({
      id,
      error:
        error instanceof Error
          ? error.message
          : "This archive could not be opened.",
    });
  }
};
