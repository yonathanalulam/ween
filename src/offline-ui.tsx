import { useState, useEffect } from "react";
import {
  Download,
  Check,
  Pause,
  Play,
  Trash2,
  Smartphone,
  ShieldCheck,
  WifiOff,
  ArrowUpRight,
} from "lucide-react";
import type { Comic, ReaderJob } from "./types";
import { isNative } from "./native";
import { useOffline } from "./use-offline";
import {
  formatBytes,
  keepOnDevice,
  offlineSupported,
  pauseDownload,
  removeDownload,
  requestPersistence,
  deviceStorage,
  localComic,
} from "./offline";

export function OfflineControl({
  comic,
  job,
  onKeep,
}: {
  comic: Comic;
  job?: ReaderJob;
  onKeep?: () => void;
}) {
  const { records, tasks } = useOffline();
  const [error, setError] = useState("");
  const record = records.find((r) => r.id === comic.id);
  const task = tasks[comic.id];
  useEffect(() => {
    if (record?.state === "ready") void localComic(record.id).catch(() => {});
  }, [record?.id, record?.state, record?.cacheName]);
  const active = task && ["preparing", "saving"].includes(task.phase);
  const start = () => {
    setError("");
    onKeep?.();
    void keepOnDevice(comic, job).catch((e) => setError(e.message));
  };
  return (
    <div className="offline-control">
      {record?.state === "ready" ? (
        <div className="offline-complete">
          <span>
            <Check size={16} />
            Kept on this device <small>{formatBytes(record.bytes)}</small>
          </span>
          <button
            className="tiny-icon"
            aria-label={`Remove offline copy of ${comic.title}`}
            onClick={() => {
              if (
                confirm(
                  "Remove this device’s downloaded copy? Bookmarks and reading progress will stay.",
                )
              )
                void removeDownload(comic.id).catch((e) => setError(e.message));
            }}
          >
            <Trash2 size={15} />
          </button>
        </div>
      ) : active ? (
        <div className="offline-saving">
          <div>
            <span>
              {task.phase === "preparing"
                ? "Preparing your offline copy…"
                : `Saving pages · ${task.downloaded} / ${task.total}`}
            </span>
            <small>Keep Ween open until this finishes.</small>
            {task.total > 0 && (
              <progress value={task.downloaded} max={task.total} />
            )}
          </div>
          <button
            className="icon-button"
            aria-label="Pause offline download"
            onClick={() => pauseDownload(comic.id)}
          >
            <Pause size={17} />
          </button>
        </div>
      ) : (
        <button
          className="button secondary keep-device"
          onClick={start}
          disabled={!offlineSupported()}
        >
          <Download size={17} />
          {record || task ? "Resume device download" : "Keep on this device"}
          <Smartphone size={15} />
        </button>
      )}
      {!offlineSupported() && (
        <p className="offline-help">
          Offline reading needs a secure HTTPS address. It also works on this
          computer at localhost.
        </p>
      )}
      {(error || task?.error) && (
        <p className="offline-error" role="alert">
          {error || task?.error}
        </p>
      )}
    </div>
  );
}

export function OfflineManager() {
  const { records, tasks, storage } = useOffline();
  const [message, setMessage] = useState("");
  const [persistence, setPersistence] = useState<boolean | undefined>();
  const ready = records.filter((r) => r.state === "ready");
  return (
    <section className="settings-card offline-settings">
      <h2>
        <Smartphone size={20} />
        Your pocket library
      </h2>
      <p>
        {isNative
          ? "Keep a comic once, then reopen the app without a connection. Your comics and reading place stay in app storage."
          : "Keep a comic once, then open it from your Home Screen even without a connection. Your reading place stays saved."}
      </p>
      <div className="offline-storage">
        <span>
          <strong>{ready.length}</strong> ready offline
        </span>
        <span>
          <strong>
            {formatBytes(records.reduce((n, r) => n + r.bytes, 0))}
          </strong>{" "}
          comic pages
        </span>
      </div>
      {storage.quota > 0 && (
        <p className="storage-caption">
          {isNative ? "Downloaded comics use" : "This site uses"}{" "}
          {formatBytes(storage.usage)} of about {formatBytes(storage.quota)}{" "}
          currently available {isNative ? "on your device" : "to it"}.
        </p>
      )}
      <div className="persistence-state">
        <ShieldCheck size={18} />
        <div>
          <strong>
            {isNative
              ? "Saved in the app’s private files"
              : (persistence ?? storage.persistent)
                ? "Persistent storage granted"
                : "Standard browser storage"}
          </strong>
          <p>
            {isNative
              ? "Downloaded pages are stored outside browser caches and iCloud backup. They stay through ordinary app restarts and updates. Deleting the app removes them."
              : (persistence ?? storage.persistent)
                ? "The browser has granted stronger protection against automatic removal."
                : "Request stronger protection for your downloads. Your browser decides whether to grant it."}
          </p>
        </div>
      </div>
      {!isNative && (
        <button
          className="button secondary"
          disabled={!offlineSupported()}
          onClick={async () => {
            const granted = await requestPersistence();
            setPersistence(granted);
            const current = await deviceStorage();
            setMessage(
              granted || current.persistent
                ? "Persistent storage is enabled."
                : "Persistence wasn’t granted. Add Ween to your Home Screen, open it there, and try again. Downloads still work with standard storage.",
            );
          }}
        >
          <ShieldCheck size={16} />
          Protect device downloads
        </button>
      )}
      {message && (
        <p className="offline-help" role="status">
          {message}
        </p>
      )}
      <div className="device-comics">
        {records.map((r) => {
          const task = tasks[r.id];
          const active = task && ["saving", "preparing"].includes(task.phase);
          return (
            <div className="device-comic" key={r.id}>
              <div>
                <a href={`#read/${r.id}`}>{r.comic.title}</a>
                <small>
                  {active
                    ? `${task.phase === "preparing" ? "Preparing" : "Saving"} · ${task.downloaded}/${task.total || r.pages.length}`
                    : r.state === "ready"
                      ? `${r.pages.length} pages · ${formatBytes(r.bytes)} · Ready offline`
                      : `${r.downloaded}/${r.pages.length} pages · Paused`}
                </small>
              </div>
              {active ? (
                <button
                  className="icon-button"
                  aria-label={`Pause download of ${r.comic.title}`}
                  onClick={() => pauseDownload(r.id)}
                >
                  <Pause size={16} />
                </button>
              ) : (
                <>
                  {r.state !== "ready" && (
                    <button
                      className="icon-button"
                      aria-label={`Resume download of ${r.comic.title}`}
                      onClick={() =>
                        void keepOnDevice(r.comic).catch((e) =>
                          setMessage(e.message),
                        )
                      }
                    >
                      <Play size={16} />
                    </button>
                  )}
                  <button
                    className="icon-button"
                    aria-label={`Remove download of ${r.comic.title}`}
                    onClick={() => {
                      if (
                        confirm(
                          `Remove the downloaded pages for “${r.comic.title}”? Your progress will stay.`,
                        )
                      )
                        void removeDownload(r.id).catch((e) =>
                          setMessage(e.message),
                        );
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                </>
              )}
            </div>
          );
        })}
      </div>
      {!records.length && (
        <div className="offline-empty">
          <WifiOff size={22} />
          <span>
            No device downloads yet. Open a comic and choose “Keep on this
            device”.
          </span>
        </div>
      )}
      {isNative ? (
        <div className="install-guide">
          <span className="eyebrow">READY WHEN YOU ARE</span>
          <p>
            Wait for “Kept on this device”, then your comic is ready without a
            connection. Ween returns to your saved reading screen and page when
            you open it again.
          </p>
          <p>
            Keep Ween open while a comic saves. If you leave the app, resume its
            download here; pages already saved stay on your device.
          </p>
          <p>
            Install TestFlight updates over the existing app to retain your
            library. Deleting Ween removes its downloads. Export a library
            backup before changing devices.
          </p>
        </div>
      ) : (
        <div className="install-guide">
          <span className="eyebrow">AT HOME ON YOUR HOME SCREEN</span>
          <ol>
            <li>Open the secure website in Safari.</li>
            <li>
              Tap Share, then <strong>Add to Home Screen</strong>.
            </li>
            <li>
              Enable <strong>Open as Web App</strong>, then Add.
            </li>
            <li>Open Ween from its new icon and download your comics there.</li>
          </ol>
          <p>
            This creates an app icon, not a live widget. Keep the app open
            during the first download. iOS can pause background work.
          </p>
          <p>
            Website data can still be cleared by you or your browser. A Home
            Screen app and persistent storage improve retention; they are not a
            permanent backup.
          </p>
          <a
            className="text-link"
            href="https://support.apple.com/guide/iphone/iphea86e5236/ios"
            target="_blank"
            rel="noreferrer"
          >
            Apple’s Home Screen instructions <ArrowUpRight size={14} />
          </a>
        </div>
      )}
    </section>
  );
}
