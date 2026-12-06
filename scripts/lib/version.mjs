// Contract stubs (docs/contracts/m8-release.md). Implemented by backend-dev, tested by test-engineer.
// Pure functions only: no file or network access, so they are easy to test.

/**
 * "0.1.0" + 57 -> "0.1.57". Keeps MAJOR.MINOR from `baseVersion` (any patch/pre-release is dropped)
 * and uses `buildNumber` as the patch. Throws on a non-semver base or a non-positive/non-integer build number.
 * @param {string} baseVersion
 * @param {number} buildNumber
 * @returns {string}
 */
export function computeVersion(baseVersion, buildNumber) {
  throw new Error("not implemented");
}

/**
 * Rewrites the app version in all three manifests, changing nothing else (formatting preserved
 * except the version value itself).
 * - packageJson: top-level "version"
 * - tauriConf: top-level "version" in src-tauri/tauri.conf.json
 * - cargoToml: the `version = "..."` line inside the [package] table only (not dependency versions)
 * Throws if `version` is not MAJOR.MINOR.PATCH or a version field can't be found.
 * @param {{ packageJson: string, tauriConf: string, cargoToml: string }} files
 * @param {string} version
 * @returns {{ packageJson: string, tauriConf: string, cargoToml: string }}
 */
export function applyVersion(files, version) {
  throw new Error("not implemented");
}

/**
 * Points the updater at a GitHub repository's latest release:
 * plugins.updater.endpoints = ["https://github.com/<repo>/releases/latest/download/latest.json"].
 * `repo` must look like "owner/name" (letters, digits, '-', '_', '.'); throws otherwise or if the
 * config has no plugins.updater section. Returns pretty-printed JSON (2-space indent, trailing newline).
 * @param {string} tauriConfText
 * @param {string} repo
 * @returns {string}
 */
export function setUpdaterEndpoint(tauriConfText, repo) {
  throw new Error("not implemented");
}
