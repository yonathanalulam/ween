# Ween for iPhone and iPad

**Earlier web-based prototype.** The native port of the original Android app is in [mobile/README.md](../mobile/README.md). Use that project for the native Yomu interface, direct downloads and persistent offline reading. The instructions below describe the earlier Capacitor prototype.

The Xcode project is `App/App.xcodeproj`. It bundles Ween's interface, fonts, archive worker and RAR runtime in the app. It does not load the deployed website as its interface. Discovery and remote reading use the existing free HTTPS reading API at `https://readween.pages.dev`.

## Build and upload on your friend's Mac

1. Install a current stable Xcode with iOS SDK support and Node.js 22.19 or newer. The project uses Capacitor 8, Swift Package Manager and iOS 15 or newer. No CocoaPods or paid build service is required.
2. Clone this repository, open Terminal in it and run:

   ```sh
   npm ci
   npm run ios:sync
   npm run ios:open
   ```

3. In Xcode, select **App → Signing & Capabilities**, select your friend's paid Apple Developer team, and enable automatic signing. Change `com.ween.reader` to an available, unique bundle identifier. Use that same identifier in `capacitor.config.ts` and App Store Connect. Keep it stable for later updates.
4. Connect an iPhone and run once. Test a small comic, **Keep on this device**, then force quit, turn on Airplane Mode and relaunch. Confirm the saved page and images work. Also test bookmarks, themes, backup import/export, and paused downloads. Simulator checks do not replace this device check.
5. In App Store Connect, create an iOS app named **Ween** with that identifier. Enter accurate beta contact information, review information, and content rights. The app has no login. Only distribute content you have rights to use.
6. In Xcode choose **Any iOS Device (arm64)** as the destination, then **Product → Archive → Distribute App → App Store Connect → Upload**.
7. Wait for Apple to process the build. In **TestFlight**, complete the requested compliance/beta information, create an external testing group, add the build and submit it for beta review. Invite the reader by email once approved. Internal testing is for eligible App Store Connect team members; it is not necessary to give a friend account administration privileges.
8. On the iPhone, install Apple's **TestFlight**, accept the invitation and install **Ween**.

TestFlight builds expire **90 days after upload**. Upload a new build before expiry, increasing **Build** in Xcode each time. Update the existing app rather than deleting it to retain device data. Apple's beta approval is required for external testing and cannot be guaranteed. See [Apple's TestFlight guide](https://developer.apple.com/testflight/) and [external testing instructions](https://developer.apple.com/help/app-store-connect/test-a-beta-version/invite-external-testers/).

## What persists

- Downloaded, normalized comic pages and covers live in the app's private **Library/NoCloud** files, outside Safari storage and purgeable browser caches. They are excluded from iCloud backup.
- Native preferences retain the library, progress, page bookmarks, reading lists, appearance, and last screen. These load before the interface mounts. No refresh is required to reopen a completed download.
- Opened comics are saved automatically by default in a new app installation. The Settings switch can disable this. Wait for **Kept on this device** before relying on offline access.
- Downloads use page checkpoints. Leaving the foreground pauses new transfers; resume from Settings after reopening. Saved pages are reused. This version does **not** claim Android DownloadManager's unlimited background transfer behavior: iOS suspends ordinary app processing.
- Previously viewed catalog metadata and covers are cached. Cached catalog results open immediately; new searches, updates and comics not kept on the device need the network.
- Backup export uses the native share sheet; import uses the iOS file picker. Backups contain library data and progress, not downloaded page files. Website data and app data are separate; export/import a library backup to transfer bookmarks and progress.
- **Import from Files** in Settings accepts personal CBZ/ZIP and CBR/RAR files up to 96 MB. The original and decoded pages stay in private app files. Interrupted imports can resume without an internet connection. Removing a downloaded import also removes its saved original; import the file again if needed. The first page supplies its local cover.
- Deleting the app removes its private data. Clearing a downloaded comic retains library progress. TestFlight expiry prevents launching the expired build; a replacement update is needed even for offline reading.

## Capabilities and limits

This app retains Ween's search, publisher filters, bookmarks, ordered reading lists, continue-reading shelf, page bookmarks, reading progress, page/scroll modes, reading direction, zoom, page jump, themes, and resumable offline downloads. The native reader keeps the screen awake while open and respects the iPhone/iPad safe areas.

Supported source copies and archive size limits match the free web reader: streamable CBZ/ZIP, plus supported RAR4/RAR5 copies up to 96 MB. ZIP64, multipart/encrypted archives and some third-party hosts are unsupported. Yomu's Android-only archive formats, panel detection, publication-run grouping, native DownloadManager and host-verification flows are not claimed as iOS parity.

No Apple credentials, certificates or provisioning profiles are stored in the repository. The app asks for no camera, microphone, location, contacts or photo-library access. HTTPS source pages open in an isolated browser outside the plugin bridge. App requests are read-only, with no account or shared library database. Hosting remains on the existing free Cloudflare service; its quotas and upstream availability still apply to online requests.

## Verification

`npm test` covers native file commits/reopening, missing/truncated page detection, preservation of committed files after write failures, preference hydration and network restrictions. Run `npm run build` and `npm run build:ios` before `npm run test:e2e`; it exercises shared reading and the packaged iOS interface/security policy in Chrome and WebKit, with the OS plugin boundary emulated. These tests verify native-adapter offline reopening, missing pages and personal file imports, but do not substitute for a physical iPhone.

The **iOS build** GitHub Actions workflow builds an unsigned simulator app with Apple's compiler. It runs only while this repository is public, using standard free macOS runners, and does not upload stored build artifacts or enable any paid service. Actual signing, an on-device offline acceptance test and App Store Connect upload require the Mac and Apple team above.
