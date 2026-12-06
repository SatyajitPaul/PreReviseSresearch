// Contract stubs (docs/contracts/m8-release.md). Implemented by backend-dev, tested by test-engineer.
// Pure functions only: no file or network access, so they are easy to test.

const NUM = "(0|[1-9]\\d*)";
const IDENT = "[0-9A-Za-z-]+";
/** Full semver 2.0: MAJOR.MINOR.PATCH[-pre][+build]. Captures MAJOR and MINOR. */
const SEMVER_RE = new RegExp(
  `^${NUM}\\.${NUM}\\.${NUM}(?:-${IDENT}(?:\\.${IDENT})*)?(?:\\+${IDENT}(?:\\.${IDENT})*)?$`,
);
/** Plain release version: MAJOR.MINOR.PATCH only. */
const PLAIN_RE = new RegExp(`^${NUM}\\.${NUM}\\.${NUM}$`);
const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

/**
 * "0.1.0" + 57 -> "0.1.57". Keeps MAJOR.MINOR from `baseVersion` (any patch/pre-release is dropped)
 * and uses `buildNumber` as the patch. Throws on a non-semver base or a non-positive/non-integer build number.
 * @param {string} baseVersion
 * @param {number} buildNumber
 * @returns {string}
 */
export function computeVersion(baseVersion, buildNumber) {
  const m = typeof baseVersion === "string" ? SEMVER_RE.exec(baseVersion.trim()) : null;
  if (!m) throw new Error(`Not a semantic version: ${JSON.stringify(baseVersion)}`);
  if (typeof buildNumber !== "number" || !Number.isSafeInteger(buildNumber) || buildNumber < 1) {
    throw new Error(`Build number must be a positive integer, got ${String(buildNumber)}`);
  }
  return `${m[1]}.${m[2]}.${buildNumber}`;
}

/**
 * Finds the string value of a top-level key in JSON text without reformatting anything.
 * Returns the [start, end) offsets of the value's string literal (including quotes), or null.
 * @param {string} text
 * @param {string} key
 */
function findTopLevelStringValue(text, key) {
  let depth = 0;
  let i = 0;
  const n = text.length;
  const readString = (start) => {
    // text[start] === '"'; returns index just past the closing quote.
    let j = start + 1;
    while (j < n) {
      const c = text[j];
      if (c === "\\") j += 2;
      else if (c === '"') return j + 1;
      else j += 1;
    }
    throw new Error("Unterminated string in JSON");
  };
  const skipWs = (j) => {
    while (j < n && /\s/.test(text[j])) j += 1;
    return j;
  };
  while (i < n) {
    const c = text[i];
    if (c === '"') {
      const end = readString(i);
      if (depth === 1) {
        const after = skipWs(end);
        if (text[after] === ":") {
          // This string is an object key at the top level.
          const name = JSON.parse(text.slice(i, end));
          const valStart = skipWs(after + 1);
          if (name === key && text[valStart] === '"') {
            return [valStart, readString(valStart)];
          }
        }
      }
      i = end;
    } else {
      if (c === "{" || c === "[") depth += 1;
      else if (c === "}" || c === "]") depth -= 1;
      i += 1;
    }
  }
  return null;
}

/** @param {string} text @param {string} version @param {string} label */
function replaceJsonVersion(text, version, label) {
  const span = findTopLevelStringValue(text, "version");
  if (!span) throw new Error(`No top-level "version" field found in ${label}`);
  return text.slice(0, span[0]) + JSON.stringify(version) + text.slice(span[1]);
}

/** @param {string} text @param {string} version */
function replaceCargoVersion(text, version) {
  const lines = text.split("\n");
  let inPackage = false;
  for (let k = 0; k < lines.length; k += 1) {
    const line = lines[k];
    const header = /^\s*\[\[?\s*([^\]]+?)\s*\]\]?\s*(#.*)?\r?$/.exec(line);
    if (header) {
      inPackage = header[1] === "package" && !line.trimStart().startsWith("[[");
      continue;
    }
    if (!inPackage) continue;
    const m = /^(\s*version\s*=\s*)"[^"]*"/.exec(line);
    if (m) {
      lines[k] = m[1] + JSON.stringify(version) + line.slice(m[0].length);
      return lines.join("\n");
    }
  }
  throw new Error('No version = "..." line found in the [package] table of Cargo.toml');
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
  if (typeof version !== "string" || !PLAIN_RE.test(version)) {
    throw new Error(`Version must be MAJOR.MINOR.PATCH, got ${JSON.stringify(version)}`);
  }
  return {
    packageJson: replaceJsonVersion(files.packageJson, version, "package.json"),
    tauriConf: replaceJsonVersion(files.tauriConf, version, "tauri.conf.json"),
    cargoToml: replaceCargoVersion(files.cargoToml, version),
  };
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
  if (typeof repo !== "string" || !REPO_RE.test(repo) || repo.split("/").some((p) => /^\.+$/.test(p))) {
    throw new Error(`Repository must look like "owner/name", got ${JSON.stringify(repo)}`);
  }
  const conf = JSON.parse(tauriConfText);
  const updater = conf?.plugins?.updater;
  if (!updater || typeof updater !== "object" || Array.isArray(updater)) {
    throw new Error("tauri.conf.json has no plugins.updater section");
  }
  updater.endpoints = [`https://github.com/${repo}/releases/latest/download/latest.json`];
  return `${JSON.stringify(conf, null, 2)}\n`;
}
