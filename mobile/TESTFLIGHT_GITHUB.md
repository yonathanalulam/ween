# TestFlight without owning a Mac

GitHub's hosted Mac builds the real native app in `mobile/` and uploads it to your Apple account. You can do the setup below on Windows. You still need an active Apple Developer Program membership. Standard GitHub-hosted runners are free for public repositories; this workflow refuses private repositories and stores no downloadable build artifacts.

## 1. Fork the repository

The friend who owns the Apple membership should fork https://github.com/yonathanalulam/ween into **their own public GitHub account**. Open the fork's Actions tab and enable workflows if GitHub asks. Use the fork for the remaining steps. Keep Apple credentials in the fork's Actions secrets, never in source files, issues, pull requests or chat.

## 2. Register the app in Apple's websites

1. Sign into https://developer.apple.com/account with the paid account and accept any pending agreements.
2. Find the 10-character **Team ID** under Membership details.
3. Under **Certificates, Identifiers & Profiles → Identifiers**, register an explicit App ID, for example `com.yourname.ween`. It must be available in your team. No extra capabilities are needed. Use this exact bundle ID everywhere below and keep it unchanged for future updates.
4. Sign into https://appstoreconnect.apple.com. Under **Apps → + → New App**, choose iOS, a name, primary language, that bundle ID and a unique SKU such as `ween-ios`. This creates the record; it does not publish the app to the App Store.

## 3. Create the distribution certificate on Windows

You need OpenSSL locally. If Git for Windows is installed in its default location, open PowerShell in a **private folder outside your repository**, then use:

```powershell
$openssl = 'C:\Program Files\Git\usr\bin\openssl.exe'
& $openssl version
& $openssl req -new -newkey rsa:2048 -nodes -keyout ween-signing.key -out ween-signing.csr -subj '/CN=Ween Distribution'
```

If that executable is elsewhere, change `$openssl` to its actual path. Run these commands from PowerShell, not Git Bash (which can rewrite the `/CN=` argument). The generated `.key` is private; only the `.csr` goes to Apple.

In the developer website, choose **Certificates → + → Apple Distribution**. Upload `ween-signing.csr` and download the certificate as `distribution.cer` into the same private folder. Then:

```powershell
& $openssl x509 -inform DER -in distribution.cer -out distribution.pem
& $openssl pkcs12 -export -inkey ween-signing.key -in distribution.pem -out ween-distribution.p12
```

The last command prompts for an export password. Set a strong, nonempty password and save it for the GitHub secret below. Keep a secure backup of the `.p12` and its password. Do not revoke certificates used by your friend's other apps.

## 4. Create an App Store distribution profile

In the developer website, choose **Profiles → + → Distribution → App Store Connect** (some screens call it **App Store**). Select the exact App ID from step 2, select the new Apple Distribution certificate, give the profile a name such as `Ween TestFlight`, then download it as `Ween.mobileprovision`. Do not choose Development, Ad Hoc or Enterprise. No iPhone device registration is needed for TestFlight.

## 5. Create an upload API key

In App Store Connect, open **Users and Access → Integrations → App Store Connect API → Team Keys**. If API access has not been requested yet, the Account Holder must enable it. Generate a team key with the **Developer** role (sufficient for build upload). Note its **Key ID** and the team's **Issuer ID**, and download the `.p8` private key. Apple only lets you download it once. This guide uses a team key, not an individual key.

## 6. Add seven GitHub Actions secrets

In the friend's fork, open **Settings → Secrets and variables → Actions → New repository secret**:

| Secret name | Value |
| --- | --- |
| `APPLE_TEAM_ID` | The 10-character Apple Team ID |
| `IOS_DISTRIBUTION_P12_BASE64` | Base64 of `ween-distribution.p12` |
| `IOS_DISTRIBUTION_P12_PASSWORD` | The export password chosen above |
| `IOS_PROFILE_BASE64` | Base64 of `Ween.mobileprovision` |
| `APPSTORE_ISSUER_ID` | Team API key Issuer ID |
| `APPSTORE_API_KEY_ID` | API Key ID |
| `APPSTORE_API_PRIVATE_KEY` | Entire `.p8` text, including BEGIN/END PRIVATE KEY lines |

To copy each binary file as Base64 without printing it in your terminal:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes((Resolve-Path '.\ween-distribution.p12'))) | Set-Clipboard
# Paste into IOS_DISTRIBUTION_P12_BASE64, then run:
[Convert]::ToBase64String([IO.File]::ReadAllBytes((Resolve-Path '.\Ween.mobileprovision'))) | Set-Clipboard
# Paste into IOS_PROFILE_BASE64.
```

Open the `.p8` in a local text editor and paste its contents directly into its GitHub secret. Clear the clipboard afterward. You do not need to share the Apple password, GitHub password, private keys or secrets with the repository owner or an assistant. Only enable this workflow on source you trust: a workflow with secret access can use those credentials.

## 7. Build and upload

In the fork's **Actions** tab, select **Upload iOS to TestFlight → Run workflow**. Choose `main`, enter the bundle ID registered in step 2, then run it. GitHub installs dependencies, generates the native project, checks the shared app, signs a standalone iPhone Release build and uploads it to App Store Connect. No local Mac, Xcode, Expo account, EAS subscription or Cloudflare credentials are needed.

The first build can take around an hour. It uses a fresh standard runner and no signed-build cache or artifact storage. Signing keys are imported into a temporary keychain and removed at the end; GitHub also discards the runner. The API private key is passed only to the upload action. The workflow has read-only repository permissions and runs only when manually requested; it never runs on a pull request.

The build number is generated from the workflow run number and attempt. Keep using the same fork/workflow for updates. If Apple reports a duplicate or older build number after migrating from another upload process, increase the build-number formula in the workflow above the previous uploaded value. If a certificate/profile expires, replace its secrets; keep the same bundle ID.

## 8. Invite the reader

After Apple's processing finishes, open **App Store Connect → your app → TestFlight**. Fill in beta details, contact information and any compliance questions. Create an external testing group, add the processed build and invite the reader's Apple email. Submit the first external build for **TestFlight App Review** when prompted; Apple decides approval. This does not require a public App Store release.

The reader installs Apple's TestFlight app on their iPhone, accepts the email invitation and installs Ween. Update through TestFlight over the existing app to retain downloaded comics and progress. Deleting the app deletes its local data. Each TestFlight build expires after **90 days**, so upload a replacement before expiry; TestFlight is not permanent distribution.

## Verification and limits

The native app already passed a standalone simulator Release build and the saved-comic/progress persistence check linked in [README.md](README.md). The signing helper and workflow structure are checked separately. This new signing/upload path has **not** completed an Apple upload yet: it requires the friend's real credentials and app record. Test downloaded reading in airplane mode and background transfers on the physical iPhone after the first upload.

References: [GitHub signing setup](https://docs.github.com/en/actions/how-tos/deploy/deploy-to-third-party-platforms/sign-xcode-applications), [standard runners](https://docs.github.com/en/actions/how-tos/write-workflows/choose-where-workflows-run/choose-the-runner-for-a-job), [Apple upload roles](https://developer.apple.com/help/app-store-connect/manage-builds/upload-builds/), [TestFlight overview](https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview/).
