<!-- Maintainer guide. User-facing docs are in README.md. -->
# Releasing PreReviseResearch
PreReviseResearch ships for **macOS** (Apple Silicon and Intel, macOS 11+) and **Windows** x64. Installed apps update themselves.

## How a release happens
- Every push to `main` or `master` runs `.github/workflows/release.yml`. It publishes version `MAJOR.MINOR.<run number>`, where MAJOR.MINOR comes from `package.json` (for example `0.1.57`). Change MAJOR.MINOR in `package.json` to start a new series. The committed version stays `x.y.0`, because CI sets the real one with `node scripts/set-version.mjs <version> --repo <owner/name>`.
- The workflow runs the same checks as CI first (`.github/workflows/ci.yml`: typecheck, frontend tests and build, `cargo test`, `cargo clippy`). It then creates a draft release `v<version>`, builds the `.dmg` files and the Windows installer, uploads them with their updater signatures, builds `latest.json` from the uploaded files (it refuses to publish unless macOS Apple Silicon, macOS Intel and Windows are all present), and publishes the release as "latest". If a build fails, use "Re-run failed jobs": the draft and the files already uploaded are reused. Drafts from older failed runs are deleted by the next release. Manual runs (`workflow_dispatch`) only release from `main` or `master`.
- The app checks `https://github.com/<owner>/<repo>/releases/latest/download/latest.json` shortly after start-up and every 6 hours, or when you click Settings → About & updates → Check for updates. Updates are verified with the Tauri updater key (public key in `src-tauri/tauri.conf.json`). That key is separate from Apple or Windows code signing.
- Pull requests and pushes to other branches only run CI.

## One-time setup
1. Create the GitHub repository and push: `gh repo create <name> --public --source . --push`, or add a remote and `git push -u origin main`.
2. Add the updater signing key as a repository secret (Settings → Secrets and variables → Actions), for example with `gh`:
   ```sh
   gh secret set TAURI_SIGNING_PRIVATE_KEY < ~/.tauri/prereviseresearch.key
   ```
   The key has an empty password, so `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` can be left unset (GitHub doesn't store empty secrets, and a missing secret counts as an empty password). Set it only if you later use a key with a password. Never commit the private key. If you lose it, installed apps can't verify new updates.
3. Push to `main`. The first release appears under Releases a few minutes later.

## Installing an unsigned build for the first time
The builds aren't signed with an Apple or Microsoft certificate yet, so the first launch needs one confirmation. Later updates install without this step.
- **macOS:** drag the app to Applications, then right-click it → **Open** → **Open**. If macOS says the app is damaged, run `xattr -cr /Applications/PreReviseResearch.app` once.
- **Windows:** when SmartScreen says "Windows protected your PC", click **More info** → **Run anyway**. The installer is per-user and needs no admin rights.

## Adding code signing later
Add these repository secrets and the next release is signed. No code changes are needed, because the workflow only uses the secrets that are set.
- **macOS (Developer ID + notarization):**
  - `APPLE_CERTIFICATE`: base64 of the exported `.p12`
  - `APPLE_CERTIFICATE_PASSWORD`
  - `APPLE_SIGNING_IDENTITY`, for example `Developer ID Application: Your Name (TEAMID)`
  - `APPLE_ID`, `APPLE_PASSWORD` (an app-specific password) and `APPLE_TEAM_ID`, used for notarization
- **Windows (Authenticode):**
  - `WINDOWS_CERTIFICATE`: base64 of the `.pfx`
  - `WINDOWS_CERTIFICATE_PASSWORD`

  The workflow imports the certificate and sets `bundle.windows.certificateThumbprint` for that build.
