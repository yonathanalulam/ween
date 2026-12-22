export type Comic = {
  origin?: "import";
  importName?: string;
  id: string;
  title: string;
  cover: string;
  publisher: string;
  year?: number;
  description: string;
  sourceUrl: string;
  date?: string;
  size?: string;
  links: { label: string; url: string }[];
  readOnline?: string;
};
export type SavedComic = {
  comic: Comic;
  savedAt: number;
  page: number;
  total: number;
  updatedAt: number;
  finished: boolean;
  bookmarked: boolean;
  pageBookmarks?: number[];
};
export type ReadingList = { id: string; name: string; ids: string[] };
export type Library = {
  version: 1;
  comics: Record<string, SavedComic>;
  lists: ReadingList[];
};
export type ReaderJob = {
  sourceKey?: string;
  id: string;
  state: "queued" | "downloading" | "extracting" | "ready" | "error";
  progress: number;
  pages?: string[];
  error?: string;
};
