#!/usr/bin/env node
// Sets the app version in package.json, src-tauri/tauri.conf.json and src-tauri/Cargo.toml,
// and optionally points the updater at a GitHub repository's latest release.
//
//   node scripts/set-version.mjs 0.1.57
//   node scripts/set-version.mjs 0.1.57 --repo owner/name
//
// Used by .github/workflows/release.yml. Don't commit the result: the repo keeps 0.1.0.
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { applyVersion, setUpdaterEndpoint } from "./lib/version.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const paths = {
  packageJson: join(root, "package.json"),
  tauriConf: join(root, "src-tauri", "tauri.conf.json"),
  cargoToml: join(root, "src-tauri", "Cargo.toml"),
};

function usage(message) {
  if (message) console.error(`Error: ${message}`);
  console.error("Usage: node scripts/set-version.mjs <MAJOR.MINOR.PATCH> [--repo owner/name]");
  process.exit(2);
}

const args = process.argv.slice(2);
let version;
let repo;
for (let i = 0; i < args.length; i += 1) {
  const arg = args[i];
  if (arg === "--repo") {
    repo = args[++i];
    if (!repo) usage("--repo needs a value like owner/name");
  } else if (arg.startsWith("--repo=")) {
    repo = arg.slice("--repo=".length);
  } else if (arg === "-h" || arg === "--help") {
    usage();
  } else if (!version) {
    version = arg;
  } else {
    usage(`unexpected argument ${arg}`);
  }
}
if (!version) usage("missing version");

/** Write then rename, so a failure never leaves a half-written manifest. */
function writeAtomic(path, text) {
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, text);
  renameSync(tmp, path);
}

try {
  const files = {
    packageJson: readFileSync(paths.packageJson, "utf8"),
    tauriConf: readFileSync(paths.tauriConf, "utf8"),
    cargoToml: readFileSync(paths.cargoToml, "utf8"),
  };
  const out = applyVersion(files, version);
  if (repo) out.tauriConf = setUpdaterEndpoint(out.tauriConf, repo);
  // Compute everything first, then write, so invalid input changes nothing.
  for (const key of Object.keys(paths)) {
    if (out[key] !== files[key]) writeAtomic(paths[key], out[key]);
  }
  console.log(`✓ version ${version}${repo ? `, updater endpoint -> ${repo}` : ""}`);
} catch (err) {
  console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
