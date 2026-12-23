# Ween native mobile — the Yomu port

This is the original React Native/Expo app from `ketiyohannes/yomu`, baseline commit `6850cac1a48bfbf08f1f7f28c85dd5696e339142`, with native iOS implementations added. It is separate from the React website and its earlier Capacitor shell. The original mobile screens, SQLite library, grouping logic, reading lists, reader gestures and panel mode are retained.

The app fetches GetComics directly, downloads files directly from source hosts, and reads the saved archives on-device. It does not fetch comics through `readween.pages.dev` or depend on that website to launch or read.

For TestFlight **without owning a Mac**, follow [the GitHub Actions setup guide](TESTFLIGHT_GITHUB.md). Your friend can keep all signing credentials in their own fork and trigger the hosted Mac build manually.

## iOS implementation

- OS-owned background transfers use `URLSession` and durable job records, replacing Android DownloadManager. Wi-Fi-only transfers use iOS network constraints. Relaunching reconnects to the same background sessions. The AppDelegate plugin routes session completion to its owner.
- Full original archives, extracted pages and panel caches persist in private app documents excluded from iCloud backup. Existing complete-page manifests avoid re-extraction on each launch. SQLite retains the library, lists, series and reading progress. Saved paths follow the current Documents directory if iOS relocates the app container during an update.
- Direct CBZ reading uses native byte-range requests, ZIP-directory bounds checks, Deflate decoding and CRC verification. It retains local pages while the complete archive downloads.
- CBZ/ZIP/EPUB use ZIPFoundation, RAR4/RAR5 use a bounded read-only bridge to vendored UnRAR 7.30, 7z uses PLzmaSDK, PDF uses PDFKit, and image/folder imports use local files. Archive paths, symlinks, entry counts and extraction sizes are checked.
- Original host-verification screens use sandboxed WebViews without the Expo module bridge. iOS file-download events and the shared cookie store connect them to the downloader. Host-triggered downloads ask for Save confirmation, external app schemes are blocked, and camera/media capture and file access are disabled in these host views.

## Build on a Mac

The app requires iOS 16.4 or newer. Use Xcode 26.6 (the CI toolchain), Node 22 and CocoaPods. The original Expo SDK 57 requires Xcode 26.4 or newer.

```sh
cd mobile
npm ci --legacy-peer-deps
npm run typecheck
npm test
npm run prebuild:ios
cd ios
pod install
open Ween.xcworkspace
```

Select the app target, your friend's Apple team and an available bundle ID in Signing & Capabilities. Keep `mobile/app.json`'s bundle identifier synchronized. Use a stable identifier for updates, run the on-device acceptance checks below, then archive a **Release** build and upload it to App Store Connect/TestFlight. Release builds bundle the app; Metro or the website is not needed. TestFlight builds expire after 90 days; an invited external beta requires Apple's review. No App Store publication is required.

For the first upload, create the app record in App Store Connect using that same bundle ID. In Xcode select **Any iOS Device (arm64)**, then **Product → Archive → Distribute App → App Store Connect → Upload**. After processing, add the build to a TestFlight group, supply the requested beta information and invite the reader. Follow [Apple's TestFlight instructions](https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview/). Before each later upload, increase `expo.ios.buildNumber` in `mobile/app.json` and regenerate the native configuration. Install updates over the existing app with the same bundle ID; deleting the app deletes its local comics.

For a standalone on-device test from Xcode, set **Edit Scheme → Run → Build Configuration → Release**. The development configuration expects Metro and is not the offline distribution build.

## Acceptance before distribution

Validated on 2026-12-23: 39 shared-app tests passed (one upstream test remains skipped), seven native archive/path tests passed, and the standalone Release app compiled, launched and reopened in an iPhone simulator. See the [Release build and launch run](https://github.com/yonathanalulam/ween/actions/runs/51216793166).

The [saved-comic runtime check](https://github.com/yonathanalulam/ween/actions/runs/51424412186) passed with a generated three-page CBZ that has no remote source. The real reader opened at saved page 2, retained the position after an in-place app update, and reused the existing extracted pages without changing their timestamps. This check reuses the compiled baseline and refuses to run if application sources differ from that baseline; only documentation and test-harness changes are excluded from the comparison.

Verify on an iPhone: download, pause/cancel/retry, Wi-Fi-only mode, putting the app in the background, relaunch reconciliation, CBZ reading during download and transition to the full saved copy, airplane-mode reopening at the saved page, import and extraction of every supported archive type, correct/incorrect passwords, multipart RAR imports, grouping/lists and panel mode. Verify unsupported or interrupted copies remain downloadable without silently losing library progress. iOS controls background scheduling and cancels background transfers when a user explicitly force-quits the app; retries must respect that platform behavior.

The free public GitHub macOS workflow checks the shared app, tests native archive and local-path helpers, generates and compiles the Xcode project, and launches the standalone Release app in an iPhone simulator. A generated local CBZ with no network source exercises the real reader, saved page position and unchanged extracted-page cache across relaunch and an in-place update. Generated project files are committed after these checks pass. The workflow uses at most 2 GB of the included GitHub build-cache allowance and does not upload billable stored build artifacts or access Apple credentials. These checks do not substitute for the physical-device checks above.

Vendored UnRAR sources retain their original license in `modules/yomu-native/ios/Vendor/unrar/license.txt`. They are from `mtgto/Unrar.swift`'s bundled UnRAR 7.30 source tree. Other library licenses are supplied by CocoaPods.
