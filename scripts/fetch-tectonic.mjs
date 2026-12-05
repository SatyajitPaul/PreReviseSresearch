#!/usr/bin/env node
// Downloads the Tectonic LaTeX engine into src-tauri/binaries/tectonic-<target-triple>[.exe]
// so Tauri can bundle it as a sidecar (bundle.externalBin).
//
//   pnpm fetch:tectonic                 # host triple (from rustc)
//   pnpm fetch:tectonic x86_64-pc-windows-msvc
import { execFileSync } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, mkdtempSync, renameSync, chmodSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const VERSION = "0.17.0";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const triple =
  process.argv[2] ??
  /host: (\S+)/.exec(execFileSync("rustc", ["-vV"], { cwd: root, encoding: "utf8" }))[1];

const isWin = triple.includes("windows");
const ext = isWin ? ".exe" : "";
const outDir = join(root, "src-tauri", "binaries");
const outFile = join(outDir, `tectonic-${triple}${ext}`);

if (existsSync(outFile) && !process.argv.includes("--force")) {
  console.log(`✓ ${outFile} already present`);
  process.exit(0);
}

const asset = `tectonic-${VERSION}-${triple}.${isWin ? "zip" : "tar.gz"}`;
const url = `https://github.com/tectonic-typesetting/tectonic/releases/download/tectonic%40${VERSION}/${asset}`;
console.log(`↓ ${url}`);

const res = await fetch(url);
if (!res.ok) {
  console.error(`Download failed: ${res.status} ${res.statusText}`);
  process.exit(1);
}
const tmp = mkdtempSync(join(tmpdir(), "tectonic-"));
const archive = join(tmp, asset);
await pipeline(Readable.fromWeb(res.body), createWriteStream(archive));

// bsdtar (macOS, Windows 10+) extracts both .tar.gz and .zip.
execFileSync("tar", ["-xf", archive, "-C", tmp]);
mkdirSync(outDir, { recursive: true });
renameSync(join(tmp, `tectonic${ext}`), outFile);
if (!isWin) chmodSync(outFile, 0o755);
rmSync(tmp, { recursive: true, force: true });
console.log(`✓ ${outFile}`);
