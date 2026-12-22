import { useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Preferences } from "@capacitor/preferences";
import { Filesystem, Directory } from "@capacitor/filesystem";
import { Upload } from "lucide-react";
import { blobBase64, nativeCache, nativeRecords } from "./native-cache";
import {
  browserPageBlob,
  prepareLocalArchive,
  releaseBrowserJob,
} from "./archive";
import { keepOnDevice } from "./offline";
import type { Comic } from "./types";

const directory = Directory.LibraryNoCloud;
export async function prepareImportedComic(comic: Comic) {
  const { uri } = await Filesystem.getUri({
    path: `ween/imports/${comic.id}`,
    directory,
  });
  const response = await fetch(Capacitor.convertFileSrc(uri));
  if (!response.ok)
    throw new Error(
      "The original import is missing. Import that file again from Settings.",
    );
  return prepareLocalArchive(
    new File([await response.blob()], comic.importName || "comic.cbz"),
  );
}
export async function removeImportedArchive(id: string) {
  if (!/^\d{1,10}$/.test(id)) return;
  await Filesystem.deleteFile({ path: `ween/imports/${id}`, directory }).catch(
    () => {},
  );
}
export function NativeImportCard({
  onImported,
}: {
  onImported: (comic: Comic) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const importFile = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    setMessage("Opening your comic…");
    let job;
    try {
      job = await prepareLocalArchive(file);
      const registry: Record<string, string> = JSON.parse(
        (await Preferences.get({ key: "ween.importRegistry" })).value || "{}",
      );
      let id = registry[job.sourceKey!];
      if (!id) {
        do {
          id = String(
            9_000_000_000 +
              (crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000_000),
          );
        } while (
          Object.values(registry).includes(id) ||
          (await nativeRecords("get", id))
        );
      }
      const comic: Comic = {
        id,
        origin: "import",
        importName: file.name,
        title: file.name.replace(/\.(cbz|zip|cbr|rar)$/i, "").slice(0, 1000),
        description: "Imported from Files. Stored only on this device.",
        publisher: "Your files",
        cover: "local",
        sourceUrl: `https://readween.pages.dev/#local/${id}`,
        links: [],
      };
      await Filesystem.writeFile({
        path: `ween/imports/${id}`,
        directory,
        data: await blobBase64(file),
        recursive: true,
      });
      registry[job.sourceKey!] = id;
      await Preferences.set({
        key: "ween.importRegistry",
        value: JSON.stringify(registry),
      });
      const firstPage = await browserPageBlob(job.pages![0]);
      await (
        await nativeCache("ween-covers")
      ).put(
        `/api/covers/${id}`,
        new Response(firstPage, {
          headers: { "Content-Type": firstPage.type },
        }),
      );
      setMessage("Saving your comic. Keep Ween open until it finishes.");
      await keepOnDevice(comic, job);
      const record = await nativeRecords("get", id);
      if (record?.state !== "ready")
        throw new Error(
          "Import paused. Resume it in Your pocket library; the original file stays in Ween.",
        );
      onImported(comic);
      setMessage("Your comic is ready offline.");
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "This file could not be imported.",
      );
    } finally {
      if (job) releaseBrowserJob(job.id);
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };
  return (
    <section className="settings-card">
      <h2>
        <Upload size={20} /> Import your comics
      </h2>
      <p>
        Choose a CBZ/ZIP or CBR/RAR from Files, up to 96 MB. Imports stay on
        this device and can resume without the internet.
      </p>
      <input
        ref={input}
        type="file"
        accept=".cbz,.zip,.cbr,.rar"
        aria-label="Choose a comic archive"
        hidden
        onChange={(event) => void importFile(event.target.files?.[0])}
      />
      <button
        className="button secondary"
        disabled={busy}
        onClick={() => input.current?.click()}
      >
        <Upload size={17} />
        {busy ? "Importing…" : "Import from Files"}
      </button>
      {message && <p role="status">{message}</p>}
    </section>
  );
}
