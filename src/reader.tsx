import { useState, useEffect, useRef, useCallback } from "react";
import type React from "react";
import {
  X,
  ChevronLeft,
  ChevronRight,
  BookOpen,
  SlidersHorizontal,
  Maximize,
  Minimize,
  Check,
  ArrowUpRight,
  RotateCcw,
  Bookmark,
  ArrowRight,
  WifiOff,
} from "lucide-react";
import type { Comic, ReaderJob, SavedComic } from "./types";
import type { Preferences } from "./main";
import { api } from "./api";
import {
  localComic,
  keepOnDevice,
  subscribeDownloads,
  downloadTasks,
} from "./offline";
import { OfflineControl } from "./offline-ui";
import { prepareReading } from "./reading-source";
import { PageImage } from "./page-image";
import { browserPageBlob } from "./archive";
import { isNative, Device } from "./native";
import { nativePageSource } from "./native-cache";

export function Reader({
  comic,
  saved,
  prefs,
  setPrefs,
  onClose,
  onProgress,
  onTogglePageBookmark,
  nextComic,
  onNext,
}: {
  comic: Comic;
  saved?: SavedComic;
  prefs: Preferences;
  setPrefs: React.Dispatch<React.SetStateAction<Preferences>>;
  onClose: () => void;
  onProgress: (comic: Comic, page: number, total: number) => void;
  onTogglePageBookmark: (page: number) => void;
  nextComic?: Comic;
  onNext: () => void;
}) {
  const [job, setJob] = useState<ReaderJob | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [linkIndex, setLinkIndex] = useState<number | undefined>(() => {
    try {
      const value = sessionStorage.getItem(`ween.copy.${comic.id}`);
      return value !== null ? Number(value) : undefined;
    } catch {
      return undefined;
    }
  });
  const [page, setPage] = useState(
    saved?.finished && !isNative ? 0 : saved?.page || 0,
  );
  const [controls, setControls] = useState(true);
  const [options, setOptions] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [deviceCopy, setDeviceCopy] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const pagesRef = useRef<HTMLImageElement[]>([]);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const initialPage = useRef(
    saved?.finished && !isNative ? 0 : saved?.page || 0,
  );
  const progressFn = useRef(onProgress);
  progressFn.current = onProgress;
  const pages = job?.pages || [];
  const ready = job?.state === "ready";
  useEffect(() => {
    if (ready && !deviceCopy && prefs.autoKeep)
      void keepOnDevice(comic, job || undefined).catch(() => {});
  }, [ready, deviceCopy, prefs.autoKeep, comic.id]);
  useEffect(() => {
    if (!ready || deviceCopy) return;
    let cancelled = false;
    const check = () => {
      const task = downloadTasks()[comic.id];
      if (task && ["preparing", "saving"].includes(task.phase)) return;
      void localComic(comic.id)
        .then((local) => {
          if (!cancelled && local) {
            setDeviceCopy(true);
            setJob({
              id: `device-${comic.id}`,
              state: "ready",
              progress: 100,
              pages: local.pages,
            });
          }
        })
        .catch(() => {});
    };
    const unsubscribe = subscribeDownloads(check);
    check();
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [ready, deviceCopy, comic.id]);
  useEffect(() => {
    let cancelled = false;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    setJob(null);
    setError("");
    const poll = async (id: string) => {
      try {
        const next = await api<ReaderJob>(`/api/reader/${id}`, {
          signal: abort.signal,
        });
        if (cancelled) return;
        setJob(next);
        if (next.state === "ready") {
          setPage(Math.min(initialPage.current, (next.pages?.length || 1) - 1));
          try {
            sessionStorage.removeItem(`ween.copy.${comic.id}`);
          } catch {
            /* optional */
          }
        } else if (next.state !== "error")
          timer = setTimeout(() => void poll(id), 1500);
      } catch (e) {
        if (!cancelled)
          setError(
            e instanceof Error ? e.message : "The reader is unavailable.",
          );
      }
    };
    const load = async () => {
      try {
        const local = await localComic(comic.id);
        if (cancelled) return;
        if (local) {
          setDeviceCopy(true);
          return {
            id: `device-${comic.id}`,
            state: "ready" as const,
            progress: 100,
            pages: local.pages,
          };
        }
      } catch {
        /* If device storage is unavailable, fall back to online reading. */
      }
      if (!navigator.onLine && comic.origin !== "import")
        throw new Error(
          "This comic is not fully downloaded on this device. Connect to the internet and choose Keep on this device first.",
        );
      setDeviceCopy(false);
      return prepareReading(comic, abort.signal, linkIndex);
    };
    load()
      .then((next) => {
        if (cancelled || !next) return;
        setJob(next);
        if (next.state === "ready")
          setPage(Math.min(initialPage.current, (next.pages?.length || 1) - 1));
        else if (next.state !== "error")
          timer = setTimeout(() => void poll(next.id), 1000);
      })
      .catch((e) => {
        if (!cancelled) setError(e.message);
      });
    return () => {
      cancelled = true;
      abort.abort();
      clearTimeout(timer);
    };
  }, [comic.id, attempt, linkIndex]);
  useEffect(() => {
    if (!ready) return;
    progressFn.current(comic, page, pages.length);
    setImageError(false);
  }, [page, ready, comic.id, pages.length]);
  useEffect(() => {
    if (!ready || prefs.mode !== "scroll") return;
    const timer = setTimeout(
      () => pagesRef.current[page]?.scrollIntoView({ block: "start" }),
      100,
    );
    return () => clearTimeout(timer);
  }, [ready, prefs.mode]);
  useEffect(() => {
    if (!ready || prefs.mode !== "pages" || page + 1 >= pages.length) return;
    if (pages[page + 1].startsWith("/__browser/")) {
      void browserPageBlob(pages[page + 1]).catch(() => {});
      return;
    }
    const image = new Image();
    if (isNative && pages[page + 1].startsWith("/__offline/"))
      void nativePageSource(pages[page + 1])
        .then((source) => {
          if (source) image.src = source;
        })
        .catch(() => {});
    else image.src = pages[page + 1];
  }, [ready, page, pages, prefs.mode]);
  const move = useCallback(
    (delta: number) => {
      setPage((p) => Math.max(0, Math.min(pages.length - 1, p + delta)));
    },
    [pages.length],
  );
  useEffect(() => {
    container.current?.focus();
  }, []);
  const jump = (next: number) => {
    const target = Math.max(0, Math.min(pages.length - 1, next));
    setPage(target);
    if (prefs.mode === "scroll")
      pagesRef.current[target]?.scrollIntoView({
        behavior: "instant",
        block: "start",
      });
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (options) setOptions(false);
        else onClose();
        return;
      }
      if (e.key === "Tab") {
        const items = container.current?.querySelectorAll<HTMLElement>(
          "button:not(:disabled), a[href], input, select",
        );
        if (items?.length) {
          const first = items[0],
            last = items[items.length - 1];
          if (
            e.shiftKey &&
            (document.activeElement === first ||
              document.activeElement === container.current)
          ) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
      }
      if (
        ["INPUT", "SELECT", "TEXTAREA", "BUTTON"].includes(
          (e.target as HTMLElement).tagName,
        )
      )
        return;
      if (!ready) return;
      if (e.key === "ArrowRight") {
        e.preventDefault();
        move(prefs.direction === "rtl" ? -1 : 1);
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        move(prefs.direction === "rtl" ? 1 : -1);
      }
      if (e.key === " " && prefs.mode === "pages") {
        e.preventDefault();
        move(e.shiftKey ? -1 : 1);
      }
      if (e.key === "Home") {
        e.preventDefault();
        setPage(0);
      }
      if (e.key === "End") {
        e.preventDefault();
        setPage(pages.length - 1);
      }
      if (e.key.toLowerCase() === "h") setControls((c) => !c);
    };
    addEventListener("keydown", key);
    const fullscreenChange = () =>
      setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", fullscreenChange);
    return () => {
      removeEventListener("keydown", key);
      document.removeEventListener("fullscreenchange", fullscreenChange);
    };
  }, [
    move,
    ready,
    prefs.direction,
    prefs.mode,
    options,
    onClose,
    pages.length,
  ]);
  useEffect(() => {
    let lock: { release: () => Promise<void> } | undefined;
    let cancelled = false;
    const wake = async () => {
      try {
        if (isNative) {
          await Device.reading({ active: true });
          return;
        }
        if ("wakeLock" in navigator && document.visibilityState === "visible") {
          const result = await navigator.wakeLock.request("screen");
          if (cancelled) void result.release();
          else lock = result;
        }
      } catch {
        /* device may decline */
      }
    };
    void wake();
    document.addEventListener("visibilitychange", wake);
    return () => {
      cancelled = true;
      void lock?.release();
      if (isNative) void Device.reading({ active: false }).catch(() => {});
      if (isNative) void Device.fullscreen({ active: false }).catch(() => {});
      document.removeEventListener("visibilitychange", wake);
    };
  }, []);
  const scrollTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  useEffect(() => () => clearTimeout(scrollTimer.current), []);
  const trackScroll = () => {
    clearTimeout(scrollTimer.current);
    scrollTimer.current = setTimeout(() => {
      const midpoint = window.innerHeight * 0.4;
      let nearest = 0;
      let distance = Infinity;
      pagesRef.current.forEach((image, i) => {
        if (!image) return;
        const box = image.getBoundingClientRect();
        const d =
          box.top <= midpoint && box.bottom > midpoint
            ? 0
            : Math.abs(box.top - midpoint);
        if (d < distance) {
          nearest = i;
          distance = d;
        }
      });
      setPage(nearest);
    }, 180);
  };
  const toggleFullscreen = async () => {
    try {
      if (isNative) {
        await Device.fullscreen({ active: !fullscreen });
        setFullscreen((value) => !value);
        return;
      }
      if (document.fullscreenElement) await document.exitFullscreen();
      else await container.current?.requestFullscreen();
    } catch {
      /* Safari can use home screen standalone mode */
    }
  };
  const failure = error || job?.error;
  return (
    <div
      className={`reader ${controls ? "" : "controls-hidden"} ${prefs.width === "wide" ? "reader-wide" : ""}`}
      ref={container}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={`Reading ${comic.title}`}
      onFocusCapture={() => setControls(true)}
    >
      <header className="reader-header">
        <button
          className="icon-button"
          aria-label="Close reader"
          onClick={onClose}
        >
          <X size={23} />
        </button>
        <div className="reader-heading">
          <span>
            {deviceCopy ? (
              <>
                <WifiOff size={10} /> READING FROM THIS DEVICE
              </>
            ) : (
              "THE READING ROOM"
            )}
          </span>
          <h1>{comic.title}</h1>
        </div>
        <div className="reader-tools">
          {ready && (
            <button
              className="icon-button"
              aria-label={
                saved?.pageBookmarks?.includes(page)
                  ? "Remove page bookmark"
                  : "Bookmark this page"
              }
              aria-pressed={saved?.pageBookmarks?.includes(page) || false}
              onClick={() => onTogglePageBookmark(page)}
            >
              <Bookmark
                size={19}
                fill={
                  saved?.pageBookmarks?.includes(page) ? "currentColor" : "none"
                }
              />
            </button>
          )}
          {document.fullscreenEnabled && (
            <button
              className="icon-button"
              aria-label={fullscreen ? "Exit fullscreen" : "Enter fullscreen"}
              onClick={() => void toggleFullscreen()}
            >
              {fullscreen ? <Minimize size={20} /> : <Maximize size={20} />}
            </button>
          )}
          <button
            className="icon-button"
            aria-label="Reader options"
            aria-expanded={options}
            onClick={() => setOptions((o) => !o)}
          >
            <SlidersHorizontal size={20} />
          </button>
        </div>
      </header>
      {options && (
        <div className="reader-options">
          <h2>Settle in.</h2>
          <label>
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
          <label>
            Direction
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
          <label>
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
          {Boolean(saved?.pageBookmarks?.length) && (
            <label>
              Saved pages
              <select
                aria-label="Jump to bookmarked page"
                value=""
                onChange={(e) => {
                  if (e.target.value !== "") jump(Number(e.target.value));
                }}
              >
                <option value="">Choose a page…</option>
                {saved!.pageBookmarks!.map((p) => (
                  <option key={p} value={p}>
                    Page {p + 1}
                  </option>
                ))}
              </select>
            </label>
          )}
          {ready && !deviceCopy && (
            <OfflineControl comic={comic} job={job || undefined} />
          )}
          {deviceCopy && (
            <p className="reader-device-note">
              <WifiOff size={14} />
              All pages are kept on this device.
            </p>
          )}
          <p>
            Tap the page to hide controls. Swipe or use arrow keys to turn
            pages. Pinch to zoom on your phone.
          </p>
          <button
            className="button secondary"
            onClick={() => setOptions(false)}
          >
            <Check size={16} />
            Done
          </button>
        </div>
      )}
      {!ready ? (
        <div className="reader-loading">
          {failure ? (
            <>
              <BookOpen size={44} />
              <h2>This copy needs a little help.</h2>
              <p>{failure}</p>
              <div className="reader-copy-select">
                <label htmlFor="copy-select">Try another reading copy</label>
                <select
                  id="copy-select"
                  value={linkIndex ?? "auto"}
                  onChange={(e) => {
                    setLinkIndex(
                      e.target.value === "auto"
                        ? undefined
                        : Number(e.target.value),
                    );
                  }}
                >
                  <option value="auto">
                    Try available copies automatically
                  </option>
                  {comic.links.map((l, i) => (
                    <option key={i} value={i}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="button-row">
                <button
                  className="button primary"
                  onClick={() => setAttempt((a) => a + 1)}
                >
                  <RotateCcw size={17} />
                  Try again
                </button>
                <a
                  className="button secondary"
                  href={comic.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open source <ArrowUpRight size={17} />
                </a>
              </div>
              <button className="text-link" onClick={onClose}>
                Back to your shelves
              </button>
            </>
          ) : (
            <>
              <div className="reader-loading-icon">
                <BookOpen size={42} />
                <span />
              </div>
              <div className="eyebrow">YOUR NEXT CHAPTER IS ON ITS WAY</div>
              <h2>
                {job?.state === "extracting"
                  ? "Laying out the pages…"
                  : job?.state === "queued"
                    ? "Saving you a seat…"
                    : "Opening your story…"}
              </h2>
              <p>
                {job?.state === "extracting"
                  ? "Preparing the comic for a comfortable read."
                  : "The first read takes a moment while we prepare this copy. Keep this page open."}
              </p>
              <div className="reader-load-track">
                <span style={{ width: `${job?.progress || 3}%` }} />
              </div>
              <small>
                {job?.state === "extracting"
                  ? "Unpacking pages"
                  : `${job?.progress || 0}% prepared`}{" "}
                · Your reading place is saved automatically
              </small>
            </>
          )}
        </div>
      ) : (
        <>
          {prefs.mode === "pages" ? (
            <div
              className="reader-stage"
              ref={scroll}
              onTouchStart={(e) => {
                touch.current =
                  e.touches.length === 1
                    ? { x: e.touches[0].clientX, y: e.touches[0].clientY }
                    : null;
              }}
              onTouchEnd={(e) => {
                if (!touch.current || prefs.width === "wide") return;
                const dx = e.changedTouches[0].clientX - touch.current.x,
                  dy = e.changedTouches[0].clientY - touch.current.y;
                if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5)
                  move(
                    (dx < 0 ? 1 : -1) * (prefs.direction === "rtl" ? -1 : 1),
                  );
                touch.current = null;
              }}
            >
              <button
                className="page-turn previous"
                aria-label="Previous page"
                disabled={page === 0}
                onClick={() => move(-1)}
              >
                <ChevronLeft size={30} />
              </button>
              <div
                className="reader-image-wrap"
                onClick={() => setControls((c) => !c)}
                onDoubleClick={() =>
                  setPrefs((p) => ({
                    ...p,
                    width: p.width === "fit" ? "wide" : "fit",
                  }))
                }
              >
                {imageError ? (
                  <div className="page-image-error">
                    <p>This page could not load.</p>
                    <button
                      className="button secondary"
                      onClick={(e) => {
                        e.stopPropagation();
                        setImageError(false);
                      }}
                    >
                      Retry page
                    </button>
                  </div>
                ) : (
                  <PageImage
                    className="reader-page-image"
                    key={pages[page]}
                    pageURL={pages[page]}
                    alt={`Page ${page + 1} of ${comic.title}`}
                    onError={() => setImageError(true)}
                    draggable={false}
                  />
                )}
              </div>
              <button
                className="page-turn next"
                aria-label="Next page"
                disabled={page === pages.length - 1}
                onClick={() => move(1)}
              >
                <ChevronRight size={30} />
              </button>
            </div>
          ) : (
            <div className="reader-scroll" ref={scroll} onScroll={trackScroll}>
              {pages.map((src, i) => (
                <PageImage
                  key={src}
                  imageRef={(el) => {
                    if (el) pagesRef.current[i] = el;
                  }}
                  pageURL={src}
                  loading={i < initialPage.current + 2 ? "eager" : "lazy"}
                  alt={`Page ${i + 1} of ${comic.title}`}
                  onClick={() => setControls((c) => !c)}
                />
              ))}
              <div className="reader-end">
                <Check size={30} />
                <h2>A good place to pause.</h2>
                <p>You’ve reached the end. Your place is saved.</p>
                {nextComic && (
                  <button
                    className="button primary next-story"
                    onClick={onNext}
                  >
                    Next in your list <ArrowRight size={17} />
                    <small>{nextComic.title}</small>
                  </button>
                )}
                <button className="button primary" onClick={onClose}>
                  Back to your shelves
                </button>
              </div>
            </div>
          )}
          <footer className="reader-footer">
            <div className="reader-page-count">
              <BookOpen size={17} />
              <strong>{page + 1}</strong>
              <span>/ {pages.length}</span>
            </div>
            <input
              type="range"
              min={1}
              max={pages.length}
              value={page + 1}
              aria-label="Reading page"
              onChange={(e) => jump(Number(e.target.value) - 1)}
            />
            <label className="page-jump">
              Jump to
              <input
                aria-label="Jump to page"
                type="number"
                min={1}
                max={pages.length}
                value={page + 1}
                onChange={(e) => {
                  if (e.target.value) jump(Number(e.target.value) - 1);
                }}
              />
            </label>
            {page === pages.length - 1 ? (
              <button
                className="reader-finish"
                onClick={nextComic ? onNext : onClose}
              >
                {nextComic ? <ArrowRight size={16} /> : <Check size={16} />}
                {nextComic ? "Next story" : "Finished"}
              </button>
            ) : (
              <span className="reader-saved">
                <Check size={14} />
                Place saved
              </span>
            )}
          </footer>
        </>
      )}
      {!controls && (
        <button
          className="show-controls"
          aria-label="Show reader controls"
          onClick={() => setControls(true)}
        >
          <SlidersHorizontal size={17} />
          {page + 1} / {pages.length}
        </button>
      )}
    </div>
  );
}
