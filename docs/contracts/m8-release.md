# Contract: M8, app icon, auto-updater, release CI (macOS and Windows)

Owner: lead. The work is split between frontend-dev, backend-dev and test-engineer, all working in parallel.

## Decisions (from the user)
- **Platforms:** macOS (Apple Silicon and Intel) and Windows x64. No Linux.
- **Repo:** public GitHub repository. Releases are public, and the updater reads `latest.json` from the latest release.
- **No Apple or Windows code-signing certificates yet.**
  - Builds are unsigned. macOS uses **ad-hoc signing** (`signingIdentity: "-"`) so Apple Silicon will run the app.
  - The workflow must pick up Apple and Windows signing secrets **automatically if they are added later**, without code changes.
  - Updates are verified with the **Tauri updater key**, which is independent of OS code signing.
- **Versioning:** every push to `main` or `master` publishes `MAJOR.MINOR.<github.run_number>`, with MAJOR.MINOR taken from `package.json`. Installed apps update to it.

## Updater key
- **Public key** (goes in `src-tauri/tauri.conf.json` → `plugins.updater.pubkey`):
  ```
  dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IEVFNjc3Qjc2RjI1QTcxQ0UKUldUT2NWcnlkbnRuN24rVzZuUTBTRzNKVnJMVXBFUmcyNzMyZUN5Y1lhVWIxeEViTEJrMEZpYU8K
  ```
- **Private key:** on the lead's machine at `~/.tauri/prereviseresearch.key`, with an empty password. It goes into the repo secrets as `TAURI_SIGNING_PRIVATE_KEY`, plus an empty `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
- **Never** commit the private key, print it, or copy it into the repo.

## Backend-dev: Rust, Tauri config, scripts, CI
1. **Plugins:**
   - Add the crates `tauri-plugin-updater = "2"` and `tauri-plugin-process = "2"`.
   - Register `tauri_plugin_updater::Builder::new().build()` and `tauri_plugin_process::init()` in `src-tauri/src/lib.rs`.
2. **`src-tauri/capabilities/default.json`:** add `"updater:default"` and `"process:allow-restart"`.
3. **`src-tauri/tauri.conf.json`:**
   - `bundle.createUpdaterArtifacts: true`
   - `bundle.targets: ["app", "dmg", "nsis"]`
   - `bundle.macOS.signingIdentity: "-"` and `bundle.macOS.minimumSystemVersion: "11.0"`
   - `bundle.windows.nsis.installMode: "currentUser"`, so updates need no admin rights.
   - `plugins.updater`:
     - `pubkey`: the key above
     - `endpoints`: `["https://github.com/OWNER/REPO/releases/latest/download/latest.json"]`, a placeholder that CI rewrites with `setUpdaterEndpoint`
     - `windows.installMode: "passive"`
4. **`scripts/lib/version.mjs`:** implement the three pure functions. The stubs, signatures and semantics are committed; read their JSDoc. Then add `scripts/set-version.mjs <version> [--repo owner/name]`, a CLI that reads the three files, applies `applyVersion` (and `setUpdaterEndpoint` if `--repo` is given), and writes them back.
5. **`.github/workflows/ci.yml`:**
   - Runs on pull requests and on pushes to non-main branches.
   - ubuntu-latest: `pnpm exec tsc --noEmit`, `pnpm test`, `pnpm build`.
   - macos-latest: `cargo test` and `cargo clippy -- -D warnings`. Fetch Tectonic first: `node scripts/fetch-tectonic.mjs aarch64-apple-darwin`.
6. **`.github/workflows/release.yml`:** on push to `main`/`master`, plus `workflow_dispatch`. Use `concurrency: release`, with permissions `contents: write`.
   - **Job `check`:** same as ci.yml. Releasing is gated on it.
   - **Job `create-release`:**
     - Computes `VERSION` with `computeVersion(pkg.version, run_number)`, using a tiny inline node command that imports `scripts/lib/version.mjs`.
     - Creates a **draft** release with tag `v<VERSION>` and name `PreReviseResearch v<VERSION>`. The body lists the commit messages since the previous tag, plus first-install instructions for unsigned builds (see the README section).
     - Outputs `release_id` and `version`.
   - **Job `build`:** matrix of
     - `macos-latest` + `aarch64-apple-darwin`
     - `macos-latest` + `x86_64-apple-darwin` (cross-compile; `rustup target add`)
     - `windows-latest` + `x86_64-pc-windows-msvc`

     Steps:
     1. checkout
     2. pnpm (`pnpm/action-setup`) and Node 20 with the pnpm cache
     3. Rust: the toolchain from `rust-toolchain.toml`, plus the matrix target
     4. `Swatinem/rust-cache` (workspace `src-tauri`)
     5. `pnpm install --frozen-lockfile`
     6. `node scripts/set-version.mjs $VERSION --repo ${{ github.repository }}`
     7. `node scripts/fetch-tectonic.mjs <target>`
     8. Export the Apple and Windows signing secrets to `$GITHUB_ENV` **only if they are non-empty**. Empty variables break the Tauri bundler. The secrets are:
        - `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`
        - `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID`
        - `WINDOWS_CERTIFICATE`, `WINDOWS_CERTIFICATE_PASSWORD`
     9. `tauri-apps/tauri-action@v0`, with:
        - `releaseId` from create-release
        - `args: --target <target>`
        - `includeUpdaterJson: true`
        - env `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` and `GITHUB_TOKEN`
   - **Job `publish`:** needs build. Un-drafts the release, making it "latest" so `releases/latest/download/latest.json` resolves.
7. **`README.md` "Releases & updates" section:**
   - How a release happens.
   - One-time setup: the repo secrets; adding `gh` and pushing.
   - Unsigned first-install steps:
     - macOS: right-click → Open, or `xattr -cr /Applications/PreReviseResearch.app`.
     - Windows: SmartScreen → More info → Run anyway.
   - How to add Apple and Windows signing later (which secrets to set).

## Frontend-dev: icon and update UI
1. **Apple-inspired icon:**
   - Source: `src-tauri/icons/source/app-icon.svg`, 1024×1024.
   - Follow the macOS Big Sur+ icon grid: an 824×824 rounded square ("squircle" look, radius ≈ 185) centred, with a soft drop shadow, transparent outside.
   - Design: depth and a subtle gradient, simple bold forms, readable at 16 px. A theme of paper, research and revision (for example, a sheet with a folded corner and an ink-blue pen or a revision tick mark).
   - Colours that work with the app's ink-blue accent `#2f5aa8`.
   - Generate every size with `pnpm tauri icon src-tauri/icons/source/app-icon.svg`. This overwrites `src-tauri/icons/*`. Keep only the outputs the macOS and Windows bundles need, and delete the generated `android/` and `ios/` folders.
   - Preview it by rendering to PNG (for example `qlmanage -t -s 512 -o <tmp> app-icon.svg`) and **look at it** at 512, 128, 32 and 16 px before committing.
   - Also use the icon as the in-app logo in `src/app/Shell.tsx` and `src/features/welcome/Welcome.tsx`, replacing the "Pr" tile. Put a copy at `src/assets/app-icon.svg`.
2. **Update UI:**
   - **`src/lib/updater.ts`** wraps `@tauri-apps/plugin-updater` (`check()`) and `@tauri-apps/plugin-process` (`relaunch()`). Both packages are already installed by the lead.
   - **Automatic checks:**
     - 10 s after start-up, then every 6 hours.
     - Skipped in dev (`import.meta.env.DEV`).
     - Errors (offline, no release yet) are silent apart from `console.warn`.
   - **When an update is found:** a small, non-blocking banner or card in the Shell (bottom-left above Settings, or a top banner) says "PreReviseResearch <version> is available", has a "What's new" disclosure with the release notes, and offers **Update & restart** and **Later**.
   - **Update & restart:**
     - Shows download progress in % from the `downloadAndInstall` progress events.
     - **Before installing:** flush editors by dispatching a `window` event `"prr:before-update"`, and wait about 300 ms so pending autosaves can finish.
     - After installing, call `relaunch()`.
   - **Later:** hide the banner until the next automatic check finds a newer version.
   - **Settings → "About & updates":**
     - The current version (`getVersion()` from `@tauri-apps/api/app`).
     - A **Check for updates** button that reports "You're up to date", the update, or the error message.
     - A link to the GitHub releases page. `opener:default` allows opening it, and the URL comes from the update metadata or the endpoint.
   - **Saving pending edits before restart:** the LaTeX `Workspace` and the reader's `NotesEditor` listen for `prr:before-update` and save pending changes immediately. Reuse their existing save functions.

## Test-engineer: phase 1 tests
- **`scripts/lib/version.test.ts`** (Vitest), against the JSDoc semantics in `scripts/lib/version.mjs`:
  - `computeVersion`: normal input, pre-release and build metadata in the base, invalid bases, and build numbers 0, −1, 1.5 and NaN.
  - `applyVersion`: only the version fields change, formatting is preserved, and Cargo dependency `version = ` lines are untouched. Use real-looking file contents copied from the repo.
  - `setUpdaterEndpoint`: valid and invalid repos, a config with no updater section, and the exact output format.
- **`scripts/release-config.test.ts`:** guardrails that read the real repo files:
  - `tauri.conf.json` has `createUpdaterArtifacts`, the pubkey equal to the contract value, an endpoint that ends in `/releases/latest/download/latest.json`, targets that include `app`, `dmg` and `nsis`, `externalBin` that includes `binaries/tectonic`, and ad-hoc signing.
  - `capabilities/default.json` includes `updater:default` and `process:allow-restart`.
  - `release.yml` exists, triggers on `main` and `master`, has a matrix covering the 3 targets, and references `TAURI_SIGNING_PRIVATE_KEY`.
  - Parse the YAML with a minimal approach: regex or line checks are fine. Don't add dependencies.
- **Phase 2 (after merge):**
  - A **local release build** for `aarch64-apple-darwin` with the updater key: `TAURI_SIGNING_PRIVATE_KEY="$(cat ~/.tauri/prereviseresearch.key)" TAURI_SIGNING_PRIVATE_KEY_PASSWORD="" pnpm tauri build --target aarch64-apple-darwin`.
  - Verify that the `.dmg`, the `.app.tar.gz` and its `.sig` are produced, and that the app bundle includes the Tectonic sidecar.
  - Review both workflows for mistakes.
