# Security boundaries

Ween is a browser reader. Giving someone its URL does not give them a connection to another reader's phone. There are no phone-control APIs, file-upload endpoints, push handlers, or routes that send files to another reader. Device downloads happen in the requesting browser after the reader chooses to keep a comic or enables automatic saving.

## Public, free deployment

Cloudflare Pages and Free Functions host the production web version. No Containers, R2, D1, paid Workers plan, or other billable service is provisioned by the deployment script. Free-tier request/CPU limits still apply. Processing comic archives happens in a dedicated browser worker; large CBZs use HTTP byte ranges. Whole-file/non-range and RAR copies are capped at 96 MB. ZIP64, encrypted and multipart archives are not supported by this free pipeline.

The site is publicly accessible without sign-in at `https://readween.pages.dev`. Anyone with the link can use it or forward it. Every response retains the browser security headers. APIs reject non-reading methods and cross-site browser requests, restrict upstream hosts and byte ranges, and enforce response-size limits. Lightweight in-memory limits allow up to 600 API requests and 480 archive requests per minute per client in each edge instance. These limits reduce casual abuse; they are not a global distributed quota. Cloudflare's free-tier limits remain the final ceiling, with quota exhaustion configured to deny requests. No paid plan is enabled by deployment.

Bookmarks, page bookmarks, reading lists, reading progress, and downloaded comics are stored in the reader's own browser. They are not uploaded to a shared user database. Visitors do not share device storage. Publishing the site does not publish anyone's collection or connect visitors to another person's phone. Keep your phone locked; browser storage is not a substitute for a device passcode. Search engines are asked not to index the site; this is not an access restriction.

## Phone/browser controls

- Permissions Policy denies camera, microphone, location, sensors, Bluetooth, USB, HID, serial, clipboard reads, payments, display capture, and local-network access. Fullscreen and a screen wake lock are allowed for reading.
- Content Security Policy restricts scripts, workers, fonts and connections to this origin, blocks framing, embedded objects and remote frames, and disables inline JavaScript. Only the specific WebAssembly capability needed for the bundled RAR reader is allowed; ordinary JavaScript `eval` is not enabled.
- No source-site scripts or advertisements are embedded. Source metadata is displayed as React text. External source links open separately with referrer protection.
- API traffic is same-origin. The free proxy accepts comic identifiers and copy numbers, never an arbitrary user-supplied target URL. Redirect destinations must stay on the explicit source/download-host allowlist. Credential-bearing URLs and private/unlisted hosts are rejected.

## Untrusted comic files

The free reader does not save or execute files from inside an archive. It indexes only bitmap page entries, uses natural page order, checks ZIP directory bounds and page checksums, and rejects unsupported compression, oversized entries, encrypted files, and oversized archives. Decompression runs in a dedicated worker with a timeout and bounded page output. Image dimensions are checked before decoding, and pages are painted into a fresh bitmap canvas before reading/offline storage. HTML/SVG disguised as a comic page is rejected. Memory caches and concurrent device downloads are bounded.

The optional local Node server additionally rejects private IPs at DNS resolution and on redirects, limits archive extraction, drops inherited secrets from the extraction subprocess environment, and re-encodes bitmap images to WebP with `sharp`. It is for local use unless placed behind equivalent authentication. Production Pages deployment does not expose this Node server or your PC.

## Native mobile port

The native Yomu port lives in `mobile/`. It runs the bundled React Native interface and fetches source metadata and files directly. It has no listening server or routes for other readers to control a phone. SQLite, original archives, extracted pages and panel caches remain in the app sandbox. Document paths follow the current app container after an update; deleting the app removes its data. Archives are decoded as local reading content, never installed or executed. Extraction validates paths, entry counts and sizes, rejects ZIP/RAR links, checks page dimensions, and verifies ZIP page CRCs. Native download/range requests require HTTPS and reject private addresses at DNS resolution and redirects. This validation does not pin DNS answers and cannot guarantee protection against DNS rebinding.

The native app requests no camera, microphone, contacts, location or photo-library access. Host-verification WebViews deny media capture and file access, do not expose the Expo native module bridge, and block navigation to external app schemes on iOS. Messages and file events from host pages require an explicit Save confirmation on iOS before starting a download. Completed originals and page caches use private Documents storage excluded from backup, rather than browser cache. iOS owns background transfer scheduling and cancels background downloads after an explicit force-quit. See [mobile/README.md](mobile/README.md) for build and physical-device acceptance checks.

## Verification and practical limits

The earlier iOS prototype under `ios/` bundles its interface with Capacitor rather than loading remote JavaScript. It uses private Library/NoCloud files for downloads, native preferences for library/progress, and bounded on-disk catalog snapshots. The native network adapter accepts only read requests to the existing HTTPS reading API. Source pages open through a separate browser without the app's plugin bridge. Release WebView debugging and link previews are disabled; no camera, microphone, contacts, location or photo-library permissions are requested. Private local imports use the same bounded archive decoder and image normalization as streamed comics. Download file metadata is committed only after file writes; missing/truncated files are detected before a copy is advertised as complete. Native download work pauses on backgrounding and can resume from saved pages. Deleting the app removes its data. See [ios/README.md](ios/README.md) for build, TestFlight and device verification steps.

Automated checks cover anonymous public access, API throttling, cross-site and upload rejection, denied browser permissions, private/unlisted upstreams, disguised image content, ZIP bounds, archive size/path limits, and offline device isolation. Chrome and WebKit tests exercise range-based reading, downloads, cold offline launches, pause/resume, missing-page recovery, backups, and normal reading features.

This is risk reduction, not a promise that software is invulnerable. Keep iOS, Safari and dependencies updated. Browser/image-decoder or dependency vulnerabilities, a compromised hosting/GitHub account, a malicious future deployment, and source outages remain possible. API tokens must stay outside the repository and be revoked after provisioning when no longer needed. Offline storage can be cleared by the reader or browser; persistent-storage grants improve retention but are not a permanent backup.
