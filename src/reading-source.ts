import { api } from "./api";
import type { Comic, ReaderJob } from "./types";
import { prepareBrowserComic } from "./archive";
let mode: Promise<string> | undefined;
export async function prepareReading(
  comic: Comic,
  signal: AbortSignal,
  linkIndex?: number,
): Promise<ReaderJob> {
  mode ||= api<{ archiveMode: string }>("/api/platform")
    .then((p) => p.archiveMode)
    .catch(() => "server");
  if ((await mode) === "browser") return prepareBrowserComic(comic, linkIndex);
  return api<ReaderJob>("/api/reader", {
    method: "POST",
    signal,
    body: JSON.stringify({ comicId: comic.id, linkIndex }),
  });
}
