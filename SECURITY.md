# Security boundaries

Ween is a browser reader. Giving someone its URL does not give them a connection to another reader's phone. There are no phone-control APIs, file-upload endpoints, push handlers, or routes that send files to another reader. Device downloads happen in the requesting browser after the reader chooses to keep a comic or enables automatic saving.

## Private, free deployment

Cloudflare Pages and Free Functions host the production web version. No Containers, R2, D1, paid Workers plan, or other billable service is provisioned by the deployment script. Free-tier request/CPU limits still apply. Processing comic archives happens in a dedicated browser worker; large CBZs use HTTP byte ranges. Whole-file/non-range and RAR copies are capped at 96 MB. ZIP64, encrypted and multipart archives are not supported by this free pipeline.

Cloudflare Access provides email one-time-PIN sign-in. The application independently verifies Access's signed JWT with `jose`: the configured issuer, audience, signature algorithm, expiry, and exact invited email must match. Missing settings, missing tokens, forged headers, and uninvited identities fail closed. Every route, including assets, passes through the private middleware. Pages quota exhaustion is configured to fail closed. Preview deployments also deny unauthenticated requests; the production Access application does not automatically grant login to preview URLs.

Bookmarks, page bookmarks, reading lists, reading progress, and downloaded comics are stored in the reader's own browser. They are not uploaded to a shared user database. Two invited readers do not share device storage. Removing someone's server access does not remotely erase files they previously saved on their own device. Keep your phone locked; browser storage is not a substitute for a device passcode.

## Phone/browser controls

- Permissions Policy denies camera, microphone, location, sensors, Bluetooth, USB, HID, serial, clipboard reads, payments, display capture, and local-network access. Fullscreen and a screen wake lock are allowed for reading.
- Content Security Policy restricts scripts, workers, fonts and connections to this origin, blocks framing, embedded objects and remote frames, and disables inline JavaScript. Only the specific WebAssembly capability needed for the bundled RAR reader is allowed; ordinary JavaScript `eval` is not enabled.
- No source-site scripts or advertisements are embedded. Source metadata is displayed as React text. External source links open separately with referrer protection.
- API traffic is same-origin. The free proxy accepts comic identifiers and copy numbers, never an arbitrary user-supplied target URL. Redirect destinations must stay on the explicit source/download-host allowlist. Credential-bearing URLs and private/unlisted hosts are rejected.

## Untrusted comic files

The free reader does not save or execute files from inside an archive. It indexes only bitmap page entries, uses natural page order, checks ZIP directory bounds and page checksums, and rejects unsupported compression, oversized entries, encrypted files, and oversized archives. Decompression runs in a dedicated worker with a timeout and bounded page output. Image dimensions are checked before decoding, and pages are painted into a fresh bitmap canvas before reading/offline storage. HTML/SVG disguised as a comic page is rejected. Memory caches and concurrent device downloads are bounded.

The optional local Node server additionally rejects private IPs at DNS resolution and on redirects, limits archive extraction, drops inherited secrets from the extraction subprocess environment, and re-encodes bitmap images to WebP with `sharp`. It is for local use unless placed behind equivalent authentication. Production Pages deployment does not expose this Node server or your PC.

## Verification and practical limits

Automated checks cover valid/invalid signed identity tokens, invited-email and audience matching, denied browser permissions, non-JSON upload rejection, private/unlisted upstreams, disguised image content, ZIP bounds, archive size/path limits, and offline device isolation. Chrome and WebKit tests exercise range-based reading, downloads, cold offline launches, pause/resume, missing-page recovery, backups, and normal reading features.

This is risk reduction, not a promise that software is invulnerable. Keep iOS, Safari and dependencies updated. Browser/image-decoder or dependency vulnerabilities, a compromised hosting/GitHub account, a malicious future deployment, and source outages remain possible. API tokens must stay outside the repository and be revoked after provisioning when no longer needed. Offline storage can be cleared by the reader or browser; persistent-storage grants improve retention but are not a permanent backup.
