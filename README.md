# Ween

The native iPhone/iPad port of the original Yomu app is in [mobile/README.md](mobile/README.md). It retains the original React Native interface and fetches comics directly. The earlier web-based iOS prototype remains under `ios/` for reference; use `mobile/` for the Android-equivalent app. The web deployment remains available separately.

A public web reading room inspired by [Yomu](https://github.com/ketiyohannes/yomu), available at **https://readween.pages.dev**. Search GetComics, bookmark stories, make ordered reading lists, and read on a phone or computer. Production uses Cloudflare Pages and Free Functions, with archive processing in the browser. An optional Node backend is included for local development.

## Run

Requires **Node.js 22.19 or newer**.

```sh
npm ci
npm run build
npm start
```

Open **http://localhost:3001**. For development, `npm run dev` serves the frontend at http://localhost:5173 and proxies the API to port 3001.

If your Windows machine has an older Node version, these commands use Node 22 without changing the system installation:

```powershell
npx -y -p node@22 -p npm@10 npm ci
npx -y -p node@22 -p npm@10 npm run build
npx -y -p node@22 -p npm@10 npm start
```

## What works

- Live GetComics title search, new arrivals, publisher filters, pagination, comic details, and cover images.
- Browser-local bookmarks, history, Continue reading, unread/reading/finished filters, library search, and sorting.
- Named reading lists, adding comics, changing reading order, and removing items.
- Server-side CBZ/ZIP and CBR/RAR extraction. The server tries available copies and delivers individual image pages to the reader.
- Page-by-page and vertical reading, saved position, swipe navigation, keyboard controls, page jumping, full-width zoom, fullscreen where available, and screen wake lock where supported.
- Paper, Olive, and Midnight palettes (plus system appearance), responsive phone/desktop layouts, reduced motion, keyboard access, and Home Screen app icons. Comic-page bookplates replace the decorative starbursts.
- Keep comics on this device, automatic saving of opened comics, resumable device downloads, download removal, storage estimates, and persistent-storage requests.
- Bookmarks for individual pages and a Next story action following your reading-list order.
- Export/import bookmarks, reading lists, and progress as JSON. Imports merge with existing data. Comic links can be shared independently of the library.

Reading controls: tap a page to show/hide controls; swipe horizontally in page mode; use arrow keys or Space / Shift+Space; Home/End jumps to the first/last page. Press H to toggle controls and Escape to close. Touch devices can pinch to zoom; double-click toggles full-width mode. Press `/` outside the reader to focus search.

## Data and source behavior

No account is required. Each browser has its own collection in localStorage. To move a collection to another browser/device, export it in Settings and import the JSON there. Clearing browser data clears that browser’s collection, so export a backup if it matters to you.

On the free deployment, supported CBZ/ZIP copies are indexed and read with HTTP byte ranges. Only the required compressed image pages are fetched. A dedicated browser worker unpacks them, validates size/checksum limits, and renders fresh bitmap pages. Hosts without range support and CBR/RAR copies require a whole-file browser download and are capped at **96 MB**. Some third-party hosts are deliberately excluded from the proxy allowlist; choose a direct or Pixeldrain copy if another host is unsupported. ZIP64, encrypted and multipart archives are not supported by this free pipeline. The optional local Node server can prepare larger supported files server-side.

### Keep comics on your iPhone

Use the **HTTPS** deployment. Offline features also work on `localhost` on a computer; they cannot work from a plain HTTP LAN address on an iPhone. In Safari, choose **Share → Add to Home Screen → Open as Web App**, then open Ween from that icon **before downloading**. The Home Screen entry is an app icon, not a live iOS widget.

Open a comic and choose **Keep on this device**. Wait for **Kept on this device** before going offline. You can also enable **Keep opened comics** in Settings to save full comics while reading. Keep Ween open during a download: iOS may suspend background work. Partially saved copies can be resumed from the comic or Settings. Already-saved pages are reused while the server’s prepared copy remains the same; if that incomplete source session has expired, a fresh copy is downloaded to avoid mixing pages from different editions.

The offline shell, fonts, downloaded image pages, and comic metadata use a service worker, Cache Storage, and IndexedDB. The reader verifies the saved pages and opens a complete device copy before contacting the server, so reading it does not depend on a live backend session. Settings includes storage usage, per-comic removal, and **Protect device downloads**, which requests persistent browser storage. “On device” in My library shows completed copies. Missing/evicted pages make a copy incomplete and available to resume; partial copies are never presented as complete offline downloads.

Offline copies are tied to this device/browser and exact site origin. Persistent storage and Home Screen installation improve retention, but a website cannot guarantee permanent storage: clearing website data removes downloads, and the browser controls storage grants/eviction. See [WebKit’s storage policy](https://webkit.org/blog/14403/updates-to-storage-policy/). JSON backups contain bookmarks, lists, page bookmarks, and progress, **not** the downloaded image pages.

The catalog is a third-party source, not a guaranteed API. Some file hosts require browser verification, return landing pages, restrict downloads by region, or have broken links. Ween tries up to four copies; you can also select one explicitly. A blocked host is shown as a readable error with a source link. Password-protected, multipart, PDF, EPUB, and 7z archives are not supported. Very large bundles should be replaced with individual issues when possible. The source’s independent category includes publishers other than Marvel/DC; finer publisher labels are best-effort.

## Host it for your iPhone

Production uses **Cloudflare Pages + Free Functions** with public access and no sign-in. No paid Containers, R2, D1, or other billable bindings are used. Free quotas still apply; excessive traffic can interrupt service until the quota resets. API throttling and download-size limits reduce casual abuse. Every response retains security headers, and each visitor's library and device downloads remain in their own browser.

Run `npm run deploy:cloudflare` while signed in to Wrangler with Cloudflare Pages deployment permissions. The project name is `readween`, and the production branch is `main`. Configure production and preview environments with `fail_open: false` and the free 10 ms CPU limit. This deployment needs no Access setup, user email allowlist, paid service bindings, or extra API token. Deployment credentials must stay outside the repository.

The public site is shareable by anyone. `robots.txt` and response headers request no indexing, but they do not make the URL secret. See [SECURITY.md](SECURITY.md) for the browser and server boundaries.

For an **optional local Docker server**, run:

```sh
docker compose up --build -d
```

The optional container listens on port 3001, runs as an unprivileged user, and has a health check. The included Compose file retains temporary pages in a named volume. This is not needed for the free Cloudflare deployment.

For testing on the same Wi-Fi, use `http://YOUR-PC-LAN-IP:3001` on your iPhone while the server is running and Windows Firewall allows the connection. Bookmarks belong to that exact origin, so export them before moving from a LAN address to a public domain. For everyday use away from home, deploy the server to a public HTTPS host. In Safari, use Share → Add to Home Screen → Open as Web App. No Apple developer account is involved.

Environment settings (set by your shell/host; `.env.example` is an example, not automatically loaded):

| Variable         | Default  | Purpose                                                      |
| ---------------- | -------- | ------------------------------------------------------------ |
| `PORT`           | `3001`   | Server port                                                  |
| `CACHE_DIR`      | `.cache` | Writable temporary directory                                 |
| `MAX_ARCHIVE_MB` | `512`    | Download limit; capped at 1024 MB                            |
| `CACHE_MAX_MB`   | `4096`   | Cache target; oldest sessions are evicted as space is needed |
| `PUBLIC_ORIGIN`  | unset    | Public HTTPS origin when the proxy changes the Host header   |
| `TRUST_PROXY`    | unset    | Set to `1` only behind exactly one trusted reverse proxy     |

Cache sessions expire after six idle hours or can be evicted sooner to reclaim space. Active readers touch their sessions when requesting pages. Server restarts invalidate reader sessions; reopening the comic restores the browser’s reading position after preparing another copy. There are two preparation slots and a bounded queue. ZIP/RAR extraction has page/count/expanded-size limits, and remote fetches reject private network destinations and validate redirects.

The optional local Node server is for local development. Production Pages uses the bounded public reader and its browser security controls. See [SECURITY.md](SECURITY.md) for controls and practical limits.

## Verify

```sh
npm test
npm run build
npm run build:ios
npx playwright install chromium webkit
npm run test:e2e
```

On a machine with Google Chrome already installed, set `PLAYWRIGHT_CHANNEL=chrome` to use it for browser tests. Tests cover archive extraction, natural page ordering, unsafe archive paths, size limits, private network rejection, catalog parsing, backup validation/merging, the complete API-to-page flow, bookmarks, reading lists, progress restoration, themes, scroll reading, and mobile layout. Service-worker tests use an isolated fixture origin to verify cold offline launches, image availability without a server, saved progress/page bookmarks, pause/resume without re-fetching completed pages, missing-page recovery, automatic device saving, deletion, and Midnight-theme persistence. Browser tests run in desktop Chrome, phone-size Chromium, and phone-size WebKit; these are browser simulations, not physical iPhone testing. A separate live smoke check was also performed against GetComics and a real 90-page CBZ.

Cloudflare Functions compile separately from the optional Node server. The free browser pipeline and a real 90-page CBZ were checked in Chrome and WebKit: two pages used about 1.7 MB of range transfers rather than downloading the 95 MB archive.

Yomu’s olive/paper/orange palette and reading-focused UI informed the web design. Android-specific native code is not needed. This repository was created in [T3 Code](https://t3.codes).
