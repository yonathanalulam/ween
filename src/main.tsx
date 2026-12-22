import React, { useState, useEffect, useRef, useCallback } from "react";
import { createRoot } from "react-dom/client";
import {
  BookOpen,
  Compass,
  Bookmark,
  List,
  Settings,
  Search,
  Sun,
  Moon,
  ArrowUpRight,
  ArrowRight,
  ArrowLeft,
  Plus,
  X,
  Check,
  ChevronUp,
  ChevronDown,
  Download,
  Upload,
  Monitor,
  ExternalLink,
  Play,
  Trash2,
  Copy,
  RotateCcw,
  LayoutGrid,
  Heart,
  Eclipse,
  WifiOff,
} from "lucide-react";
import "@fontsource/dm-sans/latin-400.css";
import "@fontsource/dm-sans/latin-500.css";
import "@fontsource/dm-sans/latin-600.css";
import "@fontsource/dm-sans/latin-700.css";
import type { Comic, Library, SavedComic } from "./types";
import { api } from "./api";
import {
  entry,
  LIBRARY_KEY,
  loadLibrary,
  mergeLibraries,
  validateLibrary,
  httpUrl,
} from "./library";
import { Reader } from "./reader";
import { StoryMark } from "./story-mark";
import { OfflineControl, OfflineManager } from "./offline-ui";
import { useOffline } from "./use-offline";
import { installOfflineWorker, localComic } from "./offline";
import "./style.css";
import {
  isNative,
  readSetting,
  saveSetting,
  shareBackup,
  shareComic,
} from "./native";
import { nativeCoverSource } from "./native-covers";
import { NativeImportCard } from "./native-import";

type Tab = "discover" | "library" | "lists" | "settings";
export type Preferences = {
  theme: "system" | "light" | "dark" | "midnight";
  mode: "pages" | "scroll";
  direction: "ltr" | "rtl";
  width: "fit" | "wide";
  autoKeep: boolean;
};
const DEFAULT_PREFS: Preferences = {
  theme: "system",
  mode: "pages",
  direction: "ltr",
  width: "fit",
  autoKeep: isNative,
};
function loadPreferences(): Preferences {
  try {
    const p = JSON.parse(readSetting("ween.preferences") || "{}");
    return {
      theme: ["system", "light", "dark", "midnight"].includes(p.theme)
        ? p.theme
        : "system",
      mode: p.mode === "scroll" ? "scroll" : "pages",
      direction: p.direction === "rtl" ? "rtl" : "ltr",
      width: p.width === "wide" ? "wide" : "fit",
      autoKeep: typeof p.autoKeep === "boolean" ? p.autoKeep : isNative,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}
function useRoute() {
  const [route, setRoute] = useState(location.hash.slice(1) || "discover");
  useEffect(() => {
    const onHash = () => setRoute(location.hash.slice(1) || "discover");
    addEventListener("hashchange", onHash);
    return () => removeEventListener("hashchange", onHash);
  }, []);
  return route;
}
export function Cover({
  comic,
  className = "",
  eager = false,
}: {
  comic: Comic;
  className?: string;
  eager?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const [nativeSource, setNativeSource] = useState<string>();
  useEffect(() => {
    if (!isNative) return;
    let cancelled = false;
    setNativeSource(undefined);
    setFailed(false);
    void nativeCoverSource(comic.id)
      .then((source) => {
        if (!cancelled) {
          setNativeSource(source);
          if (!source) setFailed(true);
        }
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [comic.id]);
  return (
    <div className={`cover ${className}`}>
      {!failed && comic.cover ? (
        <img
          src={isNative ? nativeSource : `/api/covers/${comic.id}`}
          alt={`${comic.title} cover`}
          loading={eager ? "eager" : "lazy"}
          onError={() => setFailed(true)}
        />
      ) : (
        <div className="cover-fallback">
          <BookOpen size={36} />
          <span>{comic.title}</span>
        </div>
      )}
    </div>
  );
}
const titleShort = (title: string) => title.replace(/\s*\(\d{4}\)\s*$/, "");
function App() {
  const route = useRoute();
  const [tab, setTab] = useState<Tab>("discover");
  const [library, setLibrary] = useState<Library>(loadLibrary);
  const [prefs, setPrefs] = useState<Preferences>(loadPreferences);
  const offline = useOffline();
  const [connected, setConnected] = useState(navigator.onLine);
  const [dark, setDark] = useState(
    () =>
      prefs.theme === "dark" ||
      prefs.theme === "midnight" ||
      (prefs.theme === "system" &&
        matchMedia("(prefers-color-scheme: dark)").matches),
  );
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [publisher, setPublisher] = useState("All");
  const [catalog, setCatalog] = useState<Comic[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [libraryQuery, setLibraryQuery] = useState("");
  const [filter, setFilter] = useState("All");
  const [sort, setSort] = useState("recent");
  const [selected, setSelected] = useState<Comic | null>(null);
  const [detailError, setDetailError] = useState("");
  const [newList, setNewList] = useState(false);
  const [listName, setListName] = useState("");
  const [activeList, setActiveList] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const libraryRef = useRef(library);
  libraryRef.current = library;
  const notify = useCallback((message: string) => setNotice(message), []);
  useEffect(() => {
    void installOfflineWorker().catch(() => {});
    const storageError = () =>
      setNotice(
        "Your device could not save your latest changes. Free some storage and export a backup before closing Ween.",
      );
    addEventListener("ween:storage-error", storageError);
    const connection = () => setConnected(navigator.onLine);
    addEventListener("online", connection);
    addEventListener("offline", connection);
    return () => {
      removeEventListener("online", connection);
      removeEventListener("offline", connection);
      removeEventListener("ween:storage-error", storageError);
    };
  }, []);
  useEffect(() => {
    setLibrary((old) => {
      const missing = offline.records.filter(
        (record) => !old.comics[record.id],
      );
      if (!missing.length) return old;
      return {
        ...old,
        comics: {
          ...old.comics,
          ...Object.fromEntries(
            missing.map((record) => [
              record.id,
              { ...entry(record.comic), bookmarked: true },
            ]),
          ),
        },
      };
    });
    for (const record of offline.records)
      if (record.state === "ready") void localComic(record.id).catch(() => {});
  }, [offline.records]);
  useEffect(() => {
    if (["discover", "library", "lists", "settings"].includes(route))
      setTab(route as Tab);
  }, [route]);
  useEffect(() => {
    const id = new URLSearchParams(location.search).get("comic");
    if (id && /^\d+$/.test(id)) {
      location.hash = `comic/${id}`;
      history.replaceState(null, "", location.pathname + location.hash);
    }
  }, []);
  useEffect(() => {
    try {
      saveSetting(LIBRARY_KEY, JSON.stringify(library));
    } catch {
      setNotice(
        "Your browser could not save your library. Export a backup in Settings before closing.",
      );
    }
  }, [library]);
  useEffect(() => {
    const sync = (e: StorageEvent) => {
      if (e.key === LIBRARY_KEY && e.newValue) {
        try {
          setLibrary(validateLibrary(JSON.parse(e.newValue)));
        } catch {
          /* preserve current library */
        }
      }
    };
    addEventListener("storage", sync);
    return () => removeEventListener("storage", sync);
  }, []);
  useEffect(() => {
    try {
      saveSetting("ween.preferences", JSON.stringify(prefs));
    } catch {
      /* reading still works in private mode */
    }
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const isDark =
        prefs.theme === "dark" ||
        prefs.theme === "midnight" ||
        (prefs.theme === "system" && mq.matches);
      document.documentElement.dataset.theme =
        prefs.theme === "midnight" ? "midnight" : isDark ? "dark" : "light";
      document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute(
          "content",
          prefs.theme === "midnight"
            ? "#0c0f12"
            : isDark
              ? "#181f1b"
              : "#edeedf",
        );
      setDark(isDark);
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [prefs]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 6000);
    return () => clearTimeout(t);
  }, [notice]);
  useEffect(() => {
    const abort = new AbortController();
    setLoading(true);
    setError("");
    api<{ items: Comic[]; hasMore: boolean }>(
      `/api/catalog?q=${encodeURIComponent(search)}&publisher=${publisher}&page=${page}`,
      { signal: abort.signal },
    )
      .then((result) => {
        setCatalog((old) =>
          page === 1
            ? result.items
            : [
                ...old,
                ...result.items.filter((c) => !old.some((o) => o.id === c.id)),
              ],
        );
        setHasMore(result.hasMore);
      })
      .catch((e) => {
        if (e.name !== "AbortError") setError(e.message);
      })
      .finally(() => {
        if (!abort.signal.aborted) setLoading(false);
      });
    return () => abort.abort();
  }, [search, publisher, page, retry]);
  const detailId = route.match(/^(?:comic|read)\/(\d+)$/)?.[1];
  useEffect(() => {
    if (!detailId) {
      setSelected(null);
      return;
    }
    setDetailError("");
    const existing =
      catalog.find((c) => c.id === detailId) ||
      libraryRef.current.comics[detailId]?.comic;
    setSelected(existing || null);
    if (existing?.origin === "import") return;
    const abort = new AbortController();
    api<Comic>(`/api/comics/${detailId}`, { signal: abort.signal })
      .then(setSelected)
      .catch((e) => {
        if (e.name !== "AbortError" && !existing) setDetailError(e.message);
      });
    return () => abort.abort();
  }, [detailId, retry]);
  const overlay = Boolean(detailId);
  useEffect(() => {
    if (!overlay && !newList) return;
    const old = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = old;
    };
  }, [overlay, newList]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        !["INPUT", "TEXTAREA", "SELECT"].includes(
          (e.target as HTMLElement).tagName,
        ) &&
        !overlay
      ) {
        e.preventDefault();
        location.hash = "discover";
        searchRef.current?.focus();
      }
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [overlay]);
  const go = (next: Tab) => {
    location.hash = next;
    setActiveList(null);
    window.scrollTo({ top: 0 });
  };
  const close = useCallback(() => {
    location.hash = tab;
  }, [tab]);
  const toggleBookmark = (comic: Comic) => {
    setLibrary((old) => {
      const saved = entry(comic, old.comics[comic.id]);
      return {
        ...old,
        comics: {
          ...old.comics,
          [comic.id]: { ...saved, bookmarked: !saved.bookmarked, comic },
        },
      };
    });
  };
  const updateProgress = useCallback(
    (comic: Comic, page: number, total: number) => {
      setLibrary((old) => ({
        ...old,
        comics: {
          ...old.comics,
          [comic.id]: {
            ...entry(comic, old.comics[comic.id]),
            comic,
            page,
            total,
            finished: page === total - 1,
            updatedAt: Date.now(),
          },
        },
      }));
    },
    [],
  );
  const saved = Object.values(library.comics);
  const bookmarks = saved.filter((c) => c.bookmarked);
  const continuing = saved
    .filter((c) => c.updatedAt && !c.finished)
    .sort((a, b) => b.updatedAt - a.updatedAt);
  const list = library.lists.find((l) => l.id === activeList);
  const offlineIds = new Set(
    offline.records
      .filter((record) => record.state === "ready")
      .map((record) => record.id),
  );
  const readingList =
    library.lists.find(
      (l) => l.id === activeList && l.ids.includes(selected?.id || ""),
    ) || library.lists.find((l) => l.ids.includes(selected?.id || ""));
  const followingId =
    readingList?.ids[(readingList.ids.indexOf(selected?.id || "") ?? -1) + 1];
  const nextComic = followingId
    ? library.comics[followingId]?.comic
    : undefined;
  let libraryItems = saved
    .filter((s) => s.bookmarked || s.updatedAt)
    .filter((s) =>
      s.comic.title.toLowerCase().includes(libraryQuery.toLowerCase()),
    );
  if (filter === "Bookmarked")
    libraryItems = libraryItems.filter((s) => s.bookmarked);
  if (filter === "Reading")
    libraryItems = libraryItems.filter((s) => s.updatedAt && !s.finished);
  if (filter === "Unread")
    libraryItems = libraryItems.filter((s) => !s.updatedAt && !s.finished);
  if (filter === "Finished")
    libraryItems = libraryItems.filter((s) => s.finished);
  if (filter === "On device")
    libraryItems = libraryItems.filter((s) => offlineIds.has(s.comic.id));
  libraryItems.sort((a, b) =>
    sort === "title"
      ? a.comic.title.localeCompare(b.comic.title, undefined, { numeric: true })
      : sort === "publisher"
        ? a.comic.publisher.localeCompare(b.comic.publisher)
        : Math.max(b.updatedAt, b.savedAt) - Math.max(a.updatedAt, a.savedAt),
  );
  const addToList = (comic: Comic, id: string) => {
    if (!id) return;
    setLibrary((old) => ({
      ...old,
      comics: { ...old.comics, [comic.id]: entry(comic, old.comics[comic.id]) },
      lists: old.lists.map((l) =>
        l.id === id ? { ...l, ids: [...new Set([...l.ids, comic.id])] } : l,
      ),
    }));
    notify("Added to your reading list.");
  };
  const exportLibrary = () => {
    if (isNative) {
      void shareBackup(
        JSON.stringify(library, null, 2),
        `ween-library-${new Date().toISOString().slice(0, 10)}.json`,
      ).catch(() =>
        notify("The backup could not be shared. Please try again."),
      );
      return;
    }
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(library, null, 2)], {
        type: "application/json",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `ween-library-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const importLibrary = async (file?: File) => {
    if (!file) return;
    try {
      if (file.size > 12 * 1024 * 1024)
        throw new Error("This backup is too large.");
      const imported = validateLibrary(JSON.parse(await file.text()));
      setLibrary((old) => mergeLibraries(old, imported));
      notify("Library imported. Your existing bookmarks have been kept.");
    } catch (e) {
      notify(
        e instanceof Error ? e.message : "This backup could not be imported.",
      );
    }
    if (importRef.current) importRef.current.value = "";
  };
  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setSearch(query.trim());
    go("discover");
    document.getElementById("browse")?.scrollIntoView({ behavior: "smooth" });
  };
  const createList = (e: React.FormEvent) => {
    e.preventDefault();
    const name = listName.trim();
    if (!name) return;
    const id = globalThis.crypto?.randomUUID?.() || `list-${Date.now()}`;
    setLibrary((old) => ({
      ...old,
      lists: [...old.lists, { id, name, ids: [] }],
    }));
    setNewList(false);
    setListName("");
    setActiveList(id);
    location.hash = "lists";
  };
  const card = (comic: Comic, index: number) => (
    <ComicCard
      key={comic.id}
      comic={comic}
      saved={library.comics[comic.id]}
      offline={offlineIds.has(comic.id)}
      index={index}
      onBookmark={() => toggleBookmark(comic)}
      onOpen={() => {
        location.hash = `comic/${comic.id}`;
      }}
    />
  );
  return (
    <>
      <a
        className="skip-link"
        href="#main-content"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("main-content")?.focus();
        }}
      >
        Skip to content
      </a>
      <aside
        className="sidebar"
        inert={overlay || newList}
        aria-hidden={overlay || newList || undefined}
      >
        <a className="brand" href="#discover" aria-label="Ween home">
          <span className="brand-symbol">
            <BookOpen strokeWidth={1.5} />
          </span>
          <span>
            ween<span className="brand-dot">.</span>
            <small>THE COMIC READING ROOM</small>
          </span>
        </a>
        <div className="nav-label">YOUR SPACE</div>
        <nav aria-label="Main navigation">
          {(
            [
              { id: "discover", icon: Compass, label: "Discover" },
              { id: "library", icon: Bookmark, label: "My library" },
              { id: "lists", icon: List, label: "Reading lists" },
            ] as const
          ).map((item) => (
            <a
              key={item.id}
              href={`#${item.id}`}
              className={`nav-item ${tab === item.id ? "active" : ""}`}
              onClick={() => {
                setActiveList(null);
                window.scrollTo({ top: 0 });
              }}
              aria-current={tab === item.id ? "page" : undefined}
            >
              <item.icon size={20} strokeWidth={1.65} />
              <span>{item.label}</span>
              {item.id === "library" && bookmarks.length > 0 && (
                <span className="nav-count">{bookmarks.length}</span>
              )}
              {tab === item.id && <span className="nav-active-dot" />}
            </a>
          ))}
        </nav>
        <div className="sidebar-shelves">
          <div className="nav-label">
            ON YOUR SHELVES{" "}
            <button
              className="tiny-icon"
              aria-label="Create reading list"
              onClick={() => setNewList(true)}
            >
              <Plus size={15} />
            </button>
          </div>
          {library.lists.length ? (
            library.lists.slice(0, 6).map((l) => (
              <button
                key={l.id}
                className="shelf-link"
                onClick={() => {
                  location.hash = "lists";
                  setActiveList(l.id);
                }}
              >
                <span className="shelf-dot" />
                {l.name}
                <small>{l.ids.length}</small>
              </button>
            ))
          ) : (
            <p>
              A place for your favorites.
              <br />
              Make a list, make it yours.
            </p>
          )}
        </div>
        <div className="sidebar-bottom">
          <div className="quiet-note">
            <span className="jp">読む</span>
            <p>
              One good story
              <br />
              changes your day.
            </p>
            <StoryMark className="note-mark" />
          </div>
          <a
            href="#settings"
            className={`nav-item ${tab === "settings" ? "active" : ""}`}
          >
            <Settings size={19} />
            <span>Settings & backup</span>
          </a>
          <div className="sidebar-footer">
            Made for getting lost in a story.
            <Heart size={12} />
          </div>
        </div>
      </aside>
      <div
        className="app-body"
        inert={overlay || newList}
        aria-hidden={overlay || newList || undefined}
      >
        <header className="topbar">
          <a href="#discover" className="mobile-brand">
            ween<span>.</span>
          </a>
          <div className="breadcrumb">
            <span>YOUR QUIET CORNER OF THE INTERNET</span>
            <span className="small-dot" /> <span>読む</span>
          </div>
          <div className="top-actions">
            <button
              className="icon-button"
              aria-label={
                prefs.theme === "midnight"
                  ? "Use paper theme"
                  : dark
                    ? "Use midnight theme"
                    : "Use olive theme"
              }
              onClick={() =>
                setPrefs((p) => ({
                  ...p,
                  theme:
                    prefs.theme === "midnight"
                      ? "light"
                      : dark
                        ? "midnight"
                        : "dark",
                }))
              }
            >
              {dark ? <Sun size={19} /> : <Moon size={19} />}
            </button>
            <button
              className="avatar"
              aria-label="Open settings"
              onClick={() => go("settings")}
            >
              W
            </button>
          </div>
        </header>
        <main id="main-content" tabIndex={-1}>
          {!connected && (
            <div className="offline-banner" role="status">
              <WifiOff size={17} />
              <span>You’re offline. Your pocket library is ready.</span>
              <button
                className="text-link"
                onClick={() => {
                  go("library");
                  setFilter("On device");
                }}
              >
                Read on this device <ArrowRight size={15} />
              </button>
            </div>
          )}
          {tab === "discover" && (
            <>
              <section className="hero">
                <div className="hero-copy">
                  <div className="eyebrow">
                    <span /> A QUIET PLACE FOR COMICS
                  </div>
                  <h1>
                    A little less noise.
                    <br />A little more <em>story.</em>
                  </h1>
                  <p>
                    Old favorites. New worlds. Your next can't-put-it-down.
                    <br className="desktop-break" /> Find a story and settle in.
                  </p>
                  <button
                    className="text-link"
                    onClick={() => {
                      document
                        .getElementById("browse")
                        ?.scrollIntoView({ behavior: "smooth" });
                      searchRef.current?.focus({ preventScroll: true });
                    }}
                  >
                    Find your next read <ArrowRight size={18} />
                  </button>
                </div>
                <div className="hero-art" aria-hidden="true">
                  <div className="hero-orbit" />
                  <StoryMark className="art-mark" />
                  <div className="hero-covers">
                    {catalog.slice(0, 3).map((comic, i) => (
                      <Cover
                        key={comic.id}
                        comic={comic}
                        className={`hero-cover cover-${i}`}
                        eager
                      />
                    ))}
                  </div>
                  <div className="hero-sticker">
                    <BookOpen size={16} />
                    <span>JUST ONE MORE PAGE</span>
                  </div>
                  <span className="hero-edition">GOOD STORIES, NO RUSH. ↗</span>
                </div>
              </section>
              {continuing.length > 0 && (
                <section className="continue-section">
                  <div className="section-title">
                    <h2>
                      Pick up where you left off
                      <span className="accent-dot">.</span>
                    </h2>
                    <button
                      className="text-link"
                      onClick={() => {
                        setFilter("Reading");
                        go("library");
                      }}
                    >
                      View all <ArrowRight size={16} />
                    </button>
                  </div>
                  <div className="continue-grid">
                    {continuing.slice(0, 3).map((s) => (
                      <button
                        key={s.comic.id}
                        className="continue-card"
                        onClick={() => {
                          location.hash = `read/${s.comic.id}`;
                        }}
                      >
                        <Cover comic={s.comic} />
                        <div>
                          <span className="eyebrow">CONTINUE READING</span>
                          <h3>{titleShort(s.comic.title)}</h3>
                          <p>
                            Page {s.page + 1} of {s.total}
                          </p>
                          <div className="progress-track">
                            <span
                              style={{
                                width: `${((s.page + 1) / s.total) * 100}%`,
                              }}
                            />
                          </div>
                        </div>
                        <span className="continue-play">
                          <Play size={18} />
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              )}
              <section id="browse" className="browse-section">
                <div className="section-title browse-title">
                  <div>
                    <div className="eyebrow">THE NEXT CHAPTER STARTS HERE</div>
                    <h2>
                      {search
                        ? `Results for “${search}”`
                        : "Fresh off the press"}
                      <span className="accent-dot">.</span>
                    </h2>
                  </div>
                  <span className="live-label">
                    <span /> LIVE FROM GETCOMICS
                  </span>
                </div>
                <form className="search-form" onSubmit={submitSearch}>
                  <Search size={21} />
                  <input
                    ref={searchRef}
                    aria-label="Search comics"
                    placeholder="Search a title, a character, a whole new world…"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  {query && (
                    <button
                      type="button"
                      className="tiny-icon"
                      aria-label="Clear search"
                      onClick={() => {
                        setQuery("");
                        setSearch("");
                        setPage(1);
                      }}
                    >
                      <X size={18} />
                    </button>
                  )}
                  <kbd>/</kbd>
                  <button className="search-submit" type="submit">
                    Search <ArrowRight size={16} />
                  </button>
                </form>
                <div className="browse-tools">
                  <div className="chips" aria-label="Publisher">
                    {["All", "Marvel", "DC", "Independent"].map((p) => (
                      <button
                        key={p}
                        className={`chip ${publisher === p ? "selected" : ""}`}
                        aria-pressed={publisher === p}
                        onClick={() => {
                          setPublisher(p);
                          setPage(1);
                        }}
                      >
                        {p === "All" ? "All stories" : p}
                      </button>
                    ))}
                  </div>
                  <span className="result-count">
                    {search ? "SEARCH RESULTS" : "LATEST ARRIVALS"}{" "}
                    <LayoutGrid size={15} />
                  </span>
                </div>
                {error && (
                  <ErrorPanel
                    message={error}
                    retry={() => setRetry((r) => r + 1)}
                  />
                )}
                {!error && !loading && catalog.length === 0 && (
                  <Empty
                    icon={<Search />}
                    title="No stories found"
                    description="Try another title, character, or a shorter search."
                    action={
                      <button
                        className="button primary"
                        onClick={() => {
                          setQuery("");
                          setSearch("");
                          setPublisher("All");
                        }}
                      >
                        Browse all stories
                      </button>
                    }
                  />
                )}
                <div className="comic-grid">
                  {loading && page === 1
                    ? Array.from({ length: 12 }, (_, i) => (
                        <div className="skeleton-card" key={i}>
                          <div />
                          <span />
                          <span />
                        </div>
                      ))
                    : catalog.map(card)}
                </div>
                {hasMore && !error && (
                  <div className="load-more">
                    <button
                      className="button secondary"
                      disabled={loading}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      {loading ? "Finding more stories…" : "A few more stories"}
                      <ChevronDown size={17} />
                    </button>
                    <p>There’s always another world to get lost in.</p>
                  </div>
                )}
              </section>
            </>
          )}
          {tab === "library" && (
            <>
              <PageHeading
                eyebrow="STORIES WORTH KEEPING"
                title="Your quiet shelves"
                description={`${bookmarks.length} bookmarked ${bookmarks.length === 1 ? "story" : "stories"}. A little collection of other worlds.`}
              />
              {continuing.length > 0 && (
                <button
                  className="library-resume"
                  onClick={() => {
                    location.hash = `read/${continuing[0].comic.id}`;
                  }}
                >
                  <BookOpen />
                  <span>
                    Back to{" "}
                    <strong>{titleShort(continuing[0].comic.title)}</strong>
                  </span>
                  <ArrowRight />
                </button>
              )}
              <div className="library-toolbar">
                <div className="search-form compact">
                  <Search size={19} />
                  <input
                    value={libraryQuery}
                    onChange={(e) => setLibraryQuery(e.target.value)}
                    placeholder="Find something on your shelves…"
                    aria-label="Search your library"
                  />
                </div>
                <select
                  aria-label="Sort library"
                  value={sort}
                  onChange={(e) => setSort(e.target.value)}
                >
                  <option value="recent">Recently added / read</option>
                  <option value="title">Title A–Z</option>
                  <option value="publisher">Publisher</option>
                </select>
              </div>
              <div className="browse-tools">
                <div className="chips">
                  {[
                    "All",
                    "Bookmarked",
                    "Reading",
                    "Unread",
                    "Finished",
                    "On device",
                  ].map((f) => (
                    <button
                      key={f}
                      className={`chip ${filter === f ? "selected" : ""}`}
                      onClick={() => setFilter(f)}
                    >
                      {f}
                    </button>
                  ))}
                </div>
                <span className="muted">{libraryItems.length} stories</span>
              </div>
              {libraryItems.length ? (
                <div className="comic-grid">
                  {libraryItems.map((s, i) => card(s.comic, i))}
                </div>
              ) : (
                <Empty
                  icon={<Bookmark />}
                  title={
                    saved.length
                      ? "A little quiet here"
                      : "Your next favorite belongs here"
                  }
                  description={
                    saved.length
                      ? "Try a different filter or search."
                      : "Tap the bookmark on any comic to keep it on your shelves."
                  }
                  action={
                    <button
                      className="button primary"
                      onClick={() => go("discover")}
                    >
                      Find a story <ArrowRight size={17} />
                    </button>
                  }
                />
              )}
            </>
          )}
          {tab === "lists" && (
            <>
              <PageHeading
                eyebrow="A LITTLE ORDER, A LOT OF ADVENTURE"
                title={list ? list.name : "Read it your way"}
                description={
                  list
                    ? `${list.ids.length} stories, in your own reading order.`
                    : "A weekend stack. A whole universe. Make a shelf for every mood."
                }
                action={
                  <button
                    className="button primary"
                    onClick={() => setNewList(true)}
                  >
                    <Plus size={18} />
                    New list
                  </button>
                }
              />
              {list ? (
                <>
                  <button
                    className="text-link back-lists"
                    onClick={() => setActiveList(null)}
                  >
                    <ArrowLeft size={16} />
                    All reading lists
                  </button>
                  {list.ids.length ? (
                    <div className="list-issues">
                      {list.ids.map((id, i) => {
                        const comic = library.comics[id]?.comic;
                        if (!comic) return null;
                        return (
                          <div className="list-issue" key={id}>
                            <span className="issue-order">
                              {String(i + 1).padStart(2, "0")}
                            </span>
                            <button
                              className="issue-open"
                              onClick={() => {
                                location.hash = `comic/${id}`;
                              }}
                            >
                              <Cover comic={comic} />
                              <div>
                                <span className="eyebrow">
                                  {comic.publisher}
                                </span>
                                <h3>{titleShort(comic.title)}</h3>
                                <p>
                                  {library.comics[id].finished
                                    ? "Finished"
                                    : library.comics[id].updatedAt
                                      ? `Page ${library.comics[id].page + 1} of ${library.comics[id].total}`
                                      : "Waiting for you"}
                                </p>
                              </div>
                            </button>
                            <div className="issue-actions">
                              {[-1, 1].map((delta) => (
                                <button
                                  key={delta}
                                  className="icon-button"
                                  disabled={
                                    i + delta < 0 ||
                                    i + delta >= list.ids.length
                                  }
                                  aria-label={
                                    delta < 0
                                      ? `Move ${comic.title} up`
                                      : `Move ${comic.title} down`
                                  }
                                  onClick={() =>
                                    setLibrary((old) => ({
                                      ...old,
                                      lists: old.lists.map((l) => {
                                        if (l.id !== list.id) return l;
                                        const ids = [...l.ids];
                                        [ids[i], ids[i + delta]] = [
                                          ids[i + delta],
                                          ids[i],
                                        ];
                                        return { ...l, ids };
                                      }),
                                    }))
                                  }
                                >
                                  {delta < 0 ? (
                                    <ChevronUp size={17} />
                                  ) : (
                                    <ChevronDown size={17} />
                                  )}
                                </button>
                              ))}
                              <button
                                className="icon-button"
                                aria-label={`Remove ${comic.title} from list`}
                                onClick={() =>
                                  setLibrary((old) => ({
                                    ...old,
                                    lists: old.lists.map((l) =>
                                      l.id === list.id
                                        ? {
                                            ...l,
                                            ids: l.ids.filter((c) => c !== id),
                                          }
                                        : l,
                                    ),
                                  }))
                                }
                              >
                                <X size={17} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <Empty
                      icon={<List />}
                      title="Every good list starts with one story"
                      description="Open a comic and choose this list from “Add to reading list”."
                      action={
                        <button
                          className="button primary"
                          onClick={() => go("discover")}
                        >
                          Discover comics <ArrowRight size={17} />
                        </button>
                      }
                    />
                  )}
                  <button
                    className="text-link danger delete-list"
                    onClick={() => {
                      if (
                        confirm(
                          `Delete “${list.name}”? Your comics and progress will be kept.`,
                        )
                      ) {
                        setLibrary((old) => ({
                          ...old,
                          lists: old.lists.filter((l) => l.id !== list.id),
                        }));
                        setActiveList(null);
                      }
                    }}
                  >
                    <Trash2 size={15} />
                    Delete this list
                  </button>
                </>
              ) : library.lists.length ? (
                <div className="reading-lists">
                  {library.lists.map((l) => (
                    <button
                      key={l.id}
                      className="reading-list"
                      onClick={() => setActiveList(l.id)}
                    >
                      <div className="list-covers">
                        {l.ids
                          .slice(0, 3)
                          .map(
                            (id) =>
                              library.comics[id] && (
                                <Cover
                                  key={id}
                                  comic={library.comics[id].comic}
                                />
                              ),
                          )}
                        {!l.ids.length && <BookOpen size={46} />}
                      </div>
                      <div>
                        <h3>{l.name}</h3>
                        <span>{l.ids.length} stories</span>
                        <ArrowUpRight size={22} />
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <Empty
                  icon={<List />}
                  title="Give your next adventure a name"
                  description="Collect stories in a reading order that makes sense to you."
                  action={
                    <button
                      className="button primary"
                      onClick={() => setNewList(true)}
                    >
                      <Plus size={17} />
                      Create your first list
                    </button>
                  }
                />
              )}
            </>
          )}
          {tab === "settings" && (
            <>
              <PageHeading
                eyebrow="MAKE YOURSELF AT HOME"
                title="A softer reading room"
                description="Your light, your pace, your little corner of the internet."
              />
              <div className="settings-layout">
                {isNative && (
                  <NativeImportCard
                    onImported={(comic) => {
                      setLibrary((old) => ({
                        ...old,
                        comics: {
                          ...old.comics,
                          [comic.id]: {
                            ...entry(comic, old.comics[comic.id]),
                            bookmarked: true,
                          },
                        },
                      }));
                      location.hash = `read/${comic.id}`;
                    }}
                  />
                )}
                <section className="settings-card">
                  <h2>
                    <Sun size={20} />
                    Appearance
                  </h2>
                  <p>Set the mood for your next chapter.</p>
                  <div className="theme-options">
                    {(
                      [
                        { value: "light", icon: Sun, label: "Paper" },
                        { value: "dark", icon: Moon, label: "Olive" },
                        { value: "midnight", icon: Eclipse, label: "Midnight" },
                        { value: "system", icon: Monitor, label: "System" },
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.value}
                        className={`theme-${t.value} ${prefs.theme === t.value ? "chosen" : ""}`}
                        onClick={() =>
                          setPrefs((p) => ({ ...p, theme: t.value }))
                        }
                      >
                        <t.icon size={23} />
                        {t.label}
                        {prefs.theme === t.value && <Check size={15} />}
                      </button>
                    ))}
                  </div>
                </section>
                <section className="settings-card">
                  <h2>
                    <BookOpen size={20} />
                    Reading comfort
                  </h2>
                  <p>These preferences follow you from story to story.</p>
                  <label className="setting-row auto-keep">
                    <span>
                      Keep opened comics
                      <small>
                        Automatically save every page for offline reading.
                      </small>
                    </span>
                    <input
                      type="checkbox"
                      checked={prefs.autoKeep}
                      onChange={(e) =>
                        setPrefs((p) => ({ ...p, autoKeep: e.target.checked }))
                      }
                    />
                  </label>
                  <label className="setting-row">
                    Reading mode
                    <select
                      value={prefs.mode}
                      onChange={(e) =>
                        setPrefs((p) => ({
                          ...p,
                          mode: e.target.value as Preferences["mode"],
                        }))
                      }
                    >
                      <option value="pages">Page by page</option>
                      <option value="scroll">Vertical scroll</option>
                    </select>
                  </label>
                  <label className="setting-row">
                    Reading direction
                    <select
                      value={prefs.direction}
                      onChange={(e) =>
                        setPrefs((p) => ({
                          ...p,
                          direction: e.target.value as Preferences["direction"],
                        }))
                      }
                    >
                      <option value="ltr">Left to right</option>
                      <option value="rtl">Right to left</option>
                    </select>
                  </label>
                  <label className="setting-row">
                    Page size
                    <select
                      value={prefs.width}
                      onChange={(e) =>
                        setPrefs((p) => ({
                          ...p,
                          width: e.target.value as Preferences["width"],
                        }))
                      }
                    >
                      <option value="fit">Fit to screen</option>
                      <option value="wide">Full width / zoom</option>
                    </select>
                  </label>
                </section>
                <OfflineManager />
                <section className="settings-card">
                  <h2>
                    <Bookmark size={20} />
                    Keep your collection
                  </h2>
                  <p>
                    Bookmarks, reading lists, and progress are saved in this
                    browser. Export a backup to keep a copy or move them to
                    another device. No account needed.
                  </p>
                  <div className="backup-stats">
                    <span>
                      <strong>{bookmarks.length}</strong> bookmarks
                    </span>
                    <span>
                      <strong>{library.lists.length}</strong> lists
                    </span>
                    <span>
                      <strong>{saved.filter((c) => c.finished).length}</strong>{" "}
                      finished
                    </span>
                  </div>
                  <div className="button-row">
                    <button className="button primary" onClick={exportLibrary}>
                      <Download size={17} />
                      Export library
                    </button>
                    <button
                      className="button secondary"
                      onClick={() => importRef.current?.click()}
                    >
                      <Upload size={17} />
                      Import backup
                    </button>
                  </div>
                  <input
                    hidden
                    type="file"
                    accept="application/json,.json"
                    ref={importRef}
                    onChange={(e) => void importLibrary(e.target.files?.[0])}
                  />
                </section>
                <section className="settings-card about-card">
                  <span className="jp">読む</span>
                  <h2>
                    Less collecting files.
                    <br />
                    More reading comics.
                  </h2>
                  <p>
                    Inspired by Yomu. Comic listings come from GetComics. The
                    reader opens available CBZ and CBR copies. Read online, or
                    keep a story on your device for offline reading.
                  </p>
                  <p>
                    Some hosts may require verification or have unavailable
                    links. You can choose another copy or visit the original
                    source.
                  </p>
                  <a
                    className="text-link"
                    href="https://github.com/ketiyohannes/yomu"
                    target="_blank"
                    rel="noreferrer"
                  >
                    The original Yomu <ArrowUpRight size={16} />
                  </a>
                </section>
              </div>
            </>
          )}
          <footer className="page-footer">
            <span>
              <BookOpen size={15} /> A quiet place for comics.
            </span>
            <span>
              Take your time. Enjoy the story.{" "}
              <span className="footer-jp">読む</span>
            </span>
          </footer>
        </main>
      </div>
      <nav
        className="mobile-nav"
        aria-label="Mobile navigation"
        inert={overlay || newList}
        aria-hidden={overlay || newList || undefined}
      >
        {(
          [
            { id: "discover", label: "Discover", icon: Compass },
            { id: "library", label: "Library", icon: Bookmark },
            { id: "lists", label: "Lists", icon: List },
            { id: "settings", label: "Settings", icon: Settings },
          ] as const
        ).map((t) => (
          <a
            key={t.id}
            href={`#${t.id}`}
            className={tab === t.id ? "active" : ""}
          >
            <t.icon size={21} />
            <span>{t.label}</span>
          </a>
        ))}
      </nav>
      {overlay && !route.startsWith("read/") && (
        <Modal
          onClose={close}
          label={selected?.title || "Comic details"}
          className="detail-modal"
        >
          {selected ? (
            <>
              <div className="detail-main">
                <Cover comic={selected} eager />
                <div className="detail-info">
                  <div className="eyebrow">
                    {selected.publisher}{" "}
                    {selected.year && ` / ${selected.year}`}
                  </div>
                  <h2>{titleShort(selected.title)}</h2>
                  <div className="detail-tags">
                    <span>CBZ / CBR</span>
                    {selected.size && <span>{selected.size}</span>}
                    <span>Stream to read</span>
                  </div>
                  <p>
                    {selected.description ||
                      "A new story is waiting. Open a copy to start reading."}
                  </p>
                  <div className="button-row">
                    <button
                      className="button primary"
                      onClick={() => {
                        location.hash = `read/${selected.id}`;
                      }}
                    >
                      <BookOpen size={18} />
                      {library.comics[selected.id]?.updatedAt &&
                      !library.comics[selected.id]?.finished
                        ? "Continue reading"
                        : "Read now"}
                    </button>
                    <button
                      className={`button secondary ${library.comics[selected.id]?.bookmarked ? "bookmarked" : ""}`}
                      onClick={() => toggleBookmark(selected)}
                    >
                      <Bookmark
                        size={18}
                        fill={
                          library.comics[selected.id]?.bookmarked
                            ? "currentColor"
                            : "none"
                        }
                      />
                      {library.comics[selected.id]?.bookmarked
                        ? "Saved"
                        : "Bookmark"}
                    </button>
                  </div>
                  {library.comics[selected.id]?.updatedAt > 0 && (
                    <p className="detail-progress">
                      {library.comics[selected.id].finished
                        ? "✓ You’ve finished this story."
                        : `Your place is saved: page ${library.comics[selected.id].page + 1} of ${library.comics[selected.id].total}.`}
                    </p>
                  )}
                  <OfflineControl
                    comic={selected}
                    onKeep={() =>
                      setLibrary((old) => ({
                        ...old,
                        comics: {
                          ...old.comics,
                          [selected.id]: {
                            ...entry(selected, old.comics[selected.id]),
                            bookmarked: true,
                          },
                        },
                      }))
                    }
                  />
                  <div className="detail-list-row">
                    <List size={18} />
                    <select
                      aria-label="Add to reading list"
                      value=""
                      onChange={(e) => addToList(selected, e.target.value)}
                    >
                      <option value="">Add to reading list…</option>
                      {library.lists.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name}
                          {l.ids.includes(selected.id) ? " ✓" : ""}
                        </option>
                      ))}
                    </select>
                    <button
                      className="tiny-icon"
                      aria-label="Create a reading list"
                      onClick={() => setNewList(true)}
                    >
                      <Plus size={18} />
                    </button>
                  </div>
                  <div className="detail-small-actions">
                    <button
                      className="text-link"
                      onClick={async () => {
                        try {
                          if (isNative) {
                            await shareComic(selected);
                            return;
                          }
                          await navigator.clipboard.writeText(
                            `${location.origin}/?comic=${selected.id}`,
                          );
                          notify("Comic link copied.");
                        } catch {
                          notify(
                            "Copy this page’s address to share the comic.",
                          );
                        }
                      }}
                    >
                      <Copy size={15} />
                      Share story
                    </button>
                    <button
                      className="text-link"
                      onClick={() =>
                        setLibrary((old) => ({
                          ...old,
                          comics: {
                            ...old.comics,
                            [selected.id]: {
                              ...entry(selected, old.comics[selected.id]),
                              finished: !old.comics[selected.id]?.finished,
                              page: 0,
                              updatedAt: old.comics[selected.id]?.finished
                                ? 0
                                : Date.now(),
                            },
                          },
                        }))
                      }
                    >
                      <Check size={15} />
                      {library.comics[selected.id]?.finished
                        ? "Mark unread"
                        : "Mark finished"}
                    </button>
                  </div>
                </div>
              </div>
              <div className="detail-bottom">
                <div>
                  <div className="eyebrow">A COPY FOR YOUR NEXT CHAPTER</div>
                  <h3>Choose a reading copy</h3>
                  <p>
                    Read now tries the available copies for you. Nothing to
                    install.
                  </p>
                </div>
                <div className="copy-links">
                  {selected.links.length ? (
                    selected.links.map((l, i) => (
                      <button
                        key={i}
                        className="copy-option"
                        onClick={() => {
                          sessionStorage.setItem(
                            `ween.copy.${selected.id}`,
                            String(i),
                          );
                          location.hash = `read/${selected.id}`;
                        }}
                      >
                        <BookOpen size={18} />
                        <span>
                          {l.label}
                          <small>{new URL(l.url).hostname}</small>
                        </span>
                        <ArrowRight size={17} />
                      </button>
                    ))
                  ) : (
                    <p>No direct copies were listed for this comic.</p>
                  )}
                </div>
                <a
                  href={httpUrl(selected.sourceUrl) ? selected.sourceUrl : "#"}
                  target="_blank"
                  rel="noreferrer"
                  className="text-link"
                >
                  Visit original source <ExternalLink size={14} />
                </a>
                {selected.readOnline && (
                  <a
                    href={selected.readOnline}
                    target="_blank"
                    rel="noreferrer"
                    className="text-link external-reader"
                  >
                    Open source’s online reader <ExternalLink size={14} />
                  </a>
                )}
              </div>
            </>
          ) : detailError ? (
            <ErrorPanel
              message={detailError}
              retry={() => setRetry((r) => r + 1)}
            />
          ) : (
            <div className="modal-loading">
              <div className="spinner" />
              Finding your story…
            </div>
          )}
        </Modal>
      )}
      {route.startsWith("read/") &&
        detailId &&
        (selected && selected.id === detailId ? (
          <Reader
            key={selected.id}
            comic={selected}
            saved={library.comics[selected.id]}
            prefs={prefs}
            setPrefs={setPrefs}
            onClose={close}
            onProgress={updateProgress}
            nextComic={nextComic}
            onNext={() => {
              if (nextComic) location.hash = `read/${nextComic.id}`;
            }}
            onTogglePageBookmark={(page) =>
              setLibrary((old) => {
                const saved = entry(selected, old.comics[selected.id]);
                const pages = saved.pageBookmarks || [];
                return {
                  ...old,
                  comics: {
                    ...old.comics,
                    [selected.id]: {
                      ...saved,
                      pageBookmarks: pages.includes(page)
                        ? pages.filter((p) => p !== page)
                        : [...pages, page].sort((a, b) => a - b),
                    },
                  },
                };
              })
            }
          />
        ) : (
          <div className="reader">
            <button
              className="icon-button reader-close"
              aria-label="Close reader"
              onClick={close}
            >
              <X />
            </button>
            {detailError ? (
              <ErrorPanel
                message={detailError}
                retry={() => setRetry((r) => r + 1)}
              />
            ) : (
              <div className="reader-loading">
                <div className="spinner" />
                <h2>Finding your story…</h2>
              </div>
            )}
          </div>
        ))}
      {newList && (
        <Modal
          label="Create reading list"
          onClose={() => setNewList(false)}
          className="create-modal"
        >
          <div className="eyebrow">MAKE ROOM FOR A NEW ADVENTURE</div>
          <h2>A shelf of your own.</h2>
          <p>A weekend stack, a favorite hero, a whole new universe.</p>
          <form onSubmit={createList}>
            <label htmlFor="list-name">List name</label>
            <input
              id="list-name"
              autoFocus
              maxLength={100}
              placeholder="Sunday morning stories"
              value={listName}
              onChange={(e) => setListName(e.target.value)}
            />
            <button className="button primary" disabled={!listName.trim()}>
              <Plus size={17} />
              Create reading list
            </button>
          </form>
        </Modal>
      )}
      {notice && (
        <div className="toast" role="status">
          <Check size={18} />
          <span>{notice}</span>
          <button
            aria-label="Dismiss notification"
            onClick={() => setNotice("")}
          >
            <X size={16} />
          </button>
        </div>
      )}
    </>
  );
}
function ComicCard({
  comic,
  saved,
  onOpen,
  onBookmark,
  index,
  offline,
}: {
  comic: Comic;
  saved?: SavedComic;
  onOpen: () => void;
  onBookmark: () => void;
  index: number;
  offline: boolean;
}) {
  return (
    <article
      className="comic-card"
      style={{ "--index": Math.min(index, 11) } as React.CSSProperties}
    >
      <div className="card-cover-wrap">
        <button
          className="card-cover-button"
          aria-label={`Open ${comic.title}`}
          onClick={onOpen}
        >
          <Cover comic={comic} />
          <span className="cover-read">
            <BookOpen size={17} />
            Read story <ArrowUpRight size={17} />
          </span>
        </button>
        <button
          className={`bookmark-button ${saved?.bookmarked ? "saved" : ""}`}
          aria-label={`${saved?.bookmarked ? "Remove bookmark for" : "Bookmark"} ${comic.title}`}
          aria-pressed={saved?.bookmarked || false}
          onClick={onBookmark}
        >
          <Bookmark
            size={17}
            fill={saved?.bookmarked ? "currentColor" : "none"}
          />
        </button>
        {saved?.finished && (
          <span className="finished-badge">
            <Check size={12} />
            READ
          </span>
        )}
        {offline && (
          <span className="device-badge">
            <WifiOff size={11} />
            ON DEVICE
          </span>
        )}
        {saved?.updatedAt && !saved.finished ? (
          <div className="cover-progress">
            <span
              style={{ width: `${((saved.page + 1) / saved.total) * 100}%` }}
            />
          </div>
        ) : null}
      </div>
      <div className="card-meta">
        <span className={`publisher-mark ${comic.publisher.toLowerCase()}`}>
          {comic.publisher}
        </span>
        <span>{comic.year || "COMIC"}</span>
      </div>
      <button className="card-title" onClick={onOpen}>
        {titleShort(comic.title)}
      </button>
      {saved?.updatedAt && !saved.finished ? (
        <span className="card-subtitle">
          Continue · page {saved.page + 1} of {saved.total}
        </span>
      ) : (
        <span className="card-subtitle">
          {comic.size || "A new world awaits"}
        </span>
      )}
    </article>
  );
}
function PageHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow: string;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>
          {title}
          <span className="accent-dot">.</span>
        </h1>
        <p>{description}</p>
      </div>
      {action}
    </div>
  );
}
export function ErrorPanel({
  message,
  retry,
}: {
  message: string;
  retry: () => void;
}) {
  return (
    <div className="error-panel" role="alert">
      <BookOpen size={28} />
      <h3>A small interruption</h3>
      <p>{message}</p>
      <button className="button secondary" onClick={retry}>
        <RotateCcw size={16} />
        Try again
      </button>
    </div>
  );
}
function Empty({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action: React.ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon">{icon}</div>
      <h2>{title}</h2>
      <p>{description}</p>
      {action}
    </div>
  );
}
export function Modal({
  children,
  onClose,
  label,
  className = "",
}: {
  children: React.ReactNode;
  onClose: () => void;
  label: string;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement;
    (
      ref.current?.querySelector<HTMLInputElement>("input") || ref.current
    )?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        closeRef.current();
      }
      if (e.key === "Tab") {
        const elements = ref.current?.querySelectorAll<HTMLElement>(
          'button:not(:disabled), a[href], input, select, [tabindex="0"]',
        );
        if (!elements?.length) return;
        const first = elements[0],
          last = elements[elements.length - 1];
        if (
          e.shiftKey &&
          (document.activeElement === first ||
            document.activeElement === ref.current)
        ) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    ref.current?.addEventListener("keydown", key);
    const element = ref.current;
    return () => {
      element?.removeEventListener("keydown", key);
      previous?.focus();
    };
  }, []);
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className={`modal ${className}`}
      >
        <button
          className="icon-button modal-close"
          onClick={onClose}
          aria-label="Close dialog"
        >
          <X size={20} />
        </button>
        {children}
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
