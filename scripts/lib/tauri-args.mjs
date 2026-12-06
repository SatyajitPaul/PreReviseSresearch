// Pure argument resolver for scripts/tauri.mjs.
// Automatically isolates `dev` and `build --debug` from an installed production app
// by merging src-tauri/tauri.dev.conf.json (distinct identifier + window title).

export const DEV_CONFIG_PATH = "src-tauri/tauri.dev.conf.json";

/**
 * Return the CLI arguments to pass to `@tauri-apps/cli`.
 *
 * - `dev` and `build --debug` / `build -d` receive `--config src-tauri/tauri.dev.conf.json`
 *   unless `--config` / `-c` is already specified or `PRR_TAURI_NO_DEV_CONFIG=1`.
 * - Release builds (`build` without `--debug`) and all other subcommands are untouched.
 */
export function resolveTauriArgs(args, env = process.env) {
  if (env.PRR_TAURI_NO_DEV_CONFIG === "1") return [...args];

  const ddIndex = args.indexOf("--");
  const tauriFlags = ddIndex >= 0 ? args.slice(0, ddIndex) : args;

  const subcommand = tauriFlags.find((a) => !a.startsWith("-"));
  const isDev = subcommand === "dev";
  const isDebugBuild =
    subcommand === "build" && tauriFlags.some((a) => a === "--debug" || a === "-d");

  if (!isDev && !isDebugBuild) return [...args];

  const hasExplicitConfig = tauriFlags.some(
    (a) => a === "--config" || a === "-c" || a.startsWith("--config=") || a.startsWith("-c="),
  );
  if (hasExplicitConfig) return [...args];

  const idx = args.indexOf(subcommand);
  return [...args.slice(0, idx + 1), "--config", DEV_CONFIG_PATH, ...args.slice(idx + 1)];
}
