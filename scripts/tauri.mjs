#!/usr/bin/env node
// Wrapper around @tauri-apps/cli so `pnpm tauri dev` and `pnpm tauri build --debug`
// automatically use src-tauri/tauri.dev.conf.json (isolated app identifier, WebView
// user data dir, and [DEV] window title) without affecting production release builds.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { resolveTauriArgs } from "./lib/tauri-args.mjs";

const require = createRequire(import.meta.url);
const cliPkgPath = require.resolve("@tauri-apps/cli/package.json");
const cliPkg = require(cliPkgPath);
const binRel = typeof cliPkg.bin === "string" ? cliPkg.bin : cliPkg.bin?.tauri;
if (!binRel) {
  console.error("Error: could not locate @tauri-apps/cli binary entry.");
  process.exit(1);
}

const binPath = resolve(dirname(cliPkgPath), binRel);
const forwarded = resolveTauriArgs(process.argv.slice(2));

const res = spawnSync(process.execPath, [binPath, ...forwarded], {
  stdio: "inherit",
});

if (res.error) {
  console.error(res.error);
  process.exit(1);
}
process.exit(res.status ?? 1);
