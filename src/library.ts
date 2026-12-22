import type { Comic, Library, SavedComic } from "./types";
import { readSetting } from "./native";
export const EMPTY_LIBRARY: Library = { version: 1, comics: {}, lists: [] };
export const LIBRARY_KEY = "ween.library.v1";
export function httpUrl(value: unknown): value is string {
  try {
    return (
      typeof value === "string" && /^https?:$/.test(new URL(value).protocol)
    );
  } catch {
    return false;
  }
}
export function validateLibrary(value: unknown): Library {
  if (!value || typeof value !== "object")
    throw new Error("Choose a Ween library backup.");
  const source = value as Library;
  if (
    source.version !== 1 ||
    !source.comics ||
    typeof source.comics !== "object" ||
    Array.isArray(source.comics) ||
    !Array.isArray(source.lists) ||
    Object.keys(source.comics).length > 10000 ||
    source.lists.length > 200
  )
    throw new Error("This is not a supported library backup.");
  const comics: Record<string, SavedComic> = {};
  for (const [id, saved] of Object.entries(source.comics)) {
    const c = saved?.comic;
    if (
      !/^\d{1,10}$/.test(id) ||
      !c ||
      c.id !== id ||
      typeof c.title !== "string" ||
      c.title.length > 1000 ||
      !httpUrl(c.sourceUrl) ||
      !Array.isArray(c.links) ||
      c.links.length > 100
    )
      throw new Error("The backup contains an invalid comic.");
    for (const key of ["savedAt", "page", "total", "updatedAt"] as const)
      if (!Number.isFinite(saved[key]) || saved[key] < 0)
        throw new Error("The backup contains invalid progress.");
    comics[id] = {
      comic: {
        origin: c.origin === "import" ? "import" : undefined,
        importName:
          c.origin === "import" && typeof c.importName === "string"
            ? c.importName.slice(0, 255)
            : undefined,
        id,
        title: c.title,
        cover: typeof c.cover === "string" ? c.cover : "",
        description:
          typeof c.description === "string"
            ? c.description.slice(0, 10000)
            : "",
        publisher:
          typeof c.publisher === "string" ? c.publisher : "Independent",
        year: Number(c.year) || undefined,
        sourceUrl: c.sourceUrl,
        links: c.links.filter(
          (l) => httpUrl(l.url) && typeof l.label === "string",
        ),
        readOnline: httpUrl(c.readOnline) ? c.readOnline : undefined,
      },
      savedAt: saved.savedAt,
      page: Math.floor(saved.page),
      total: Math.floor(saved.total),
      updatedAt: saved.updatedAt,
      finished: saved.finished === true,
      bookmarked: saved.bookmarked === true,
      pageBookmarks: Array.isArray(saved.pageBookmarks)
        ? [
            ...new Set(
              saved.pageBookmarks.filter(
                (page) =>
                  Number.isInteger(page) && page >= 0 && page < saved.total,
              ),
            ),
          ].sort((a, b) => a - b)
        : [],
    };
  }
  const ids = new Set<string>();
  const lists = source.lists.map((list) => {
    if (
      !list ||
      typeof list.id !== "string" ||
      !/^[\w-]{1,100}$/.test(list.id) ||
      ids.has(list.id) ||
      typeof list.name !== "string" ||
      !list.name.trim() ||
      list.name.length > 100 ||
      !Array.isArray(list.ids) ||
      list.ids.length > 10000
    )
      throw new Error("The backup contains an invalid reading list.");
    ids.add(list.id);
    return {
      id: list.id,
      name: list.name,
      ids: [
        ...new Set(
          list.ids.filter(
            (id) => typeof id === "string" && Object.hasOwn(comics, id),
          ),
        ),
      ],
    };
  });
  return { version: 1, comics, lists };
}
export function loadLibrary(): Library {
  try {
    const raw = readSetting(LIBRARY_KEY);
    return raw
      ? validateLibrary(JSON.parse(raw))
      : structuredClone(EMPTY_LIBRARY);
  } catch {
    return structuredClone(EMPTY_LIBRARY);
  }
}
export function entry(comic: Comic, old?: SavedComic): SavedComic {
  return (
    old || {
      comic,
      page: 0,
      total: 0,
      savedAt: Date.now(),
      updatedAt: 0,
      finished: false,
      bookmarked: false,
    }
  );
}
export function mergeLibraries(current: Library, imported: Library): Library {
  const comics = { ...current.comics };
  Object.values(imported.comics).forEach((next) => {
    const old = comics[next.comic.id];
    comics[next.comic.id] = old
      ? {
          ...(old.updatedAt > next.updatedAt ? old : next),
          bookmarked: old.bookmarked || next.bookmarked,
          pageBookmarks: [
            ...new Set([
              ...(old.pageBookmarks || []),
              ...(next.pageBookmarks || []),
            ]),
          ].sort((a, b) => a - b),
        }
      : next;
  });
  const lists = current.lists.map((list) => ({ ...list, ids: [...list.ids] }));
  imported.lists.forEach((next) => {
    const old = lists.find((l) => l.id === next.id);
    if (old) old.ids = [...new Set([...old.ids, ...next.ids])];
    else lists.push(next);
  });
  return { version: 1, comics, lists };
}
