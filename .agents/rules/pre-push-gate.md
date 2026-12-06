# Pre-Push Verification Gate

Never push code to GitHub (`git push`) until **BOTH** frontend and backend checks pass cleanly. No untested or buggy code may be pushed to `origin`.

Required checks (matching `.github/workflows/ci.yml`):
1. **Frontend**:
   - `tsc --noEmit`
   - `vitest run`
   - `vite build`
2. **Backend**:
   - `cargo test` (in `src-tauri/`)
   - `cargo clippy --all-targets -- -D warnings` (in `src-tauri/`)

Run `pnpm check` (which executes `node scripts/check.mjs` across all 5 steps). If any step fails or cannot be verified in the current environment, fix it or report the blocker to the user before pushing—never silently skip backend or frontend checks.
