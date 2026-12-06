import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DEV_CONFIG_PATH, resolveTauriArgs } from "./tauri-args.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));

describe("resolveTauriArgs", () => {
  it("injects the dev config for `tauri dev`", () => {
    expect(resolveTauriArgs(["dev"], {})).toEqual(["dev", "--config", DEV_CONFIG_PATH]);
  });

  it("injects the dev config before `--` passthrough args", () => {
    expect(resolveTauriArgs(["dev", "--", "--features", "foo"], {})).toEqual([
      "dev",
      "--config",
      DEV_CONFIG_PATH,
      "--",
      "--features",
      "foo",
    ]);
  });

  it("injects the dev config for `tauri build --debug` and `-d`", () => {
    expect(resolveTauriArgs(["build", "--debug"], {})).toEqual([
      "build",
      "--config",
      DEV_CONFIG_PATH,
      "--debug",
    ]);
    expect(resolveTauriArgs(["build", "-d"], {})).toEqual([
      "build",
      "--config",
      DEV_CONFIG_PATH,
      "-d",
    ]);
  });

  it("never alters production release builds", () => {
    expect(resolveTauriArgs(["build"], {})).toEqual(["build"]);
    expect(resolveTauriArgs(["build", "--target", "x86_64-pc-windows-msvc"], {})).toEqual([
      "build",
      "--target",
      "x86_64-pc-windows-msvc",
    ]);
    // `--debug` after `--` is not a Tauri CLI build flag
    expect(resolveTauriArgs(["build", "--", "--debug"], {})).toEqual(["build", "--", "--debug"]);
  });

  it("respects an explicit --config / -c override", () => {
    expect(resolveTauriArgs(["dev", "--config", "custom.json"], {})).toEqual([
      "dev",
      "--config",
      "custom.json",
    ]);
    expect(resolveTauriArgs(["dev", "-c=custom.json"], {})).toEqual(["dev", "-c=custom.json"]);
  });

  it("respects PRR_TAURI_NO_DEV_CONFIG=1", () => {
    expect(resolveTauriArgs(["dev"], { PRR_TAURI_NO_DEV_CONFIG: "1" })).toEqual(["dev"]);
  });
});

describe("src-tauri/tauri.dev.conf.json", () => {
  it("exists and uses a distinct identifier and product name from production", () => {
    const devPath = path.join(root, DEV_CONFIG_PATH);
    const prodPath = path.join(root, "src-tauri/tauri.conf.json");
    expect(existsSync(devPath)).toBe(true);
    const devConf = JSON.parse(readFileSync(devPath, "utf8"));
    const prodConf = JSON.parse(readFileSync(prodPath, "utf8"));
    expect(devConf.identifier).toBeTruthy();
    expect(devConf.identifier).not.toBe(prodConf.identifier);
    expect(devConf.productName).toBeTruthy();
    expect(devConf.productName).not.toBe(prodConf.productName);
    expect(devConf.app?.windows?.[0]?.title).toContain("DEV");
  });
});
