// Tests for the pure release-version helpers (docs/contracts/m8-release.md, scripts/lib/version.mjs JSDoc).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { applyVersion, computeVersion, setUpdaterEndpoint } from "./version.mjs";

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));

// ---------------------------------------------------------------------------
// Fixtures: copies of the repo manifests as of the M8 contract commit (plus the
// updater section the contract adds to tauri.conf.json).
// ---------------------------------------------------------------------------

const PACKAGE_JSON = `{
  "name": "prereviseresearch",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc && vite build",
    "preview": "vite preview",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "tauri": "tauri",
    "fetch:tectonic": "node scripts/fetch-tectonic.mjs"
  },
  "dependencies": {
    "@tanstack/react-query": "^5.62.0",
    "@tauri-apps/api": "^2",
    "@tauri-apps/plugin-process": "^2.4.0",
    "@tauri-apps/plugin-updater": "^2.14.1",
    "pdfjs-dist": "~4.10.38",
    "react": "^19.1.0"
  },
  "devDependencies": {
    "@tauri-apps/cli": "^2",
    "typescript": "~5.8.3",
    "vitest": "~3.1.4"
  },
  "pnpm": {
    "onlyBuiltDependencies": [
      "esbuild",
      "@tailwindcss/oxide"
    ]
  }
}
`;

const PUBKEY =
  "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IEVFNjc3Qjc2RjI1QTcxQ0UKUldUT2NWcnlkbnRuN24rVzZuUTBTRzNKVnJMVXBFUmcyNzMyZUN5Y1lhVWIxeEViTEJrMEZpYU8K";

const TAURI_CONF = `{
  "$schema": "https://schema.tauri.app/config/2",
  "productName": "PreReviseResearch",
  "version": "0.1.0",
  "identifier": "com.prereviseresearch.app",
  "build": {
    "beforeDevCommand": "pnpm fetch:tectonic && pnpm dev",
    "devUrl": "http://localhost:1420",
    "beforeBuildCommand": "pnpm fetch:tectonic && pnpm build",
    "frontendDist": "../dist"
  },
  "app": {
    "windows": [
      {
        "label": "main",
        "title": "PreReviseResearch",
        "width": 1360,
        "height": 860,
        "minWidth": 960,
        "minHeight": 600
      }
    ],
    "security": {
      "csp": null,
      "assetProtocol": {
        "enable": true,
        "scope": [
          "**"
        ]
      }
    }
  },
  "bundle": {
    "active": true,
    "targets": [
      "app",
      "dmg",
      "nsis"
    ],
    "createUpdaterArtifacts": true,
    "category": "Education",
    "shortDescription": "Manage, read and write research papers",
    "icon": [
      "icons/32x32.png",
      "icons/128x128.png",
      "icons/128x128@2x.png",
      "icons/icon.icns",
      "icons/icon.ico"
    ],
    "externalBin": [
      "binaries/tectonic"
    ],
    "macOS": {
      "signingIdentity": "-",
      "minimumSystemVersion": "11.0"
    },
    "windows": {
      "nsis": {
        "installMode": "currentUser"
      }
    }
  },
  "plugins": {
    "updater": {
      "pubkey": "${PUBKEY}",
      "endpoints": [
        "https://github.com/OWNER/REPO/releases/latest/download/latest.json"
      ],
      "windows": {
        "installMode": "passive"
      }
    }
  }
}
`;

const CARGO_TOML = `[package]
name = "prereviseresearch"
version = "0.1.0"
description = "PreReviseResearch - manage, read and write research papers"
authors = ["PreReviseResearch"]
edition = "2021"

[lib]
name = "prereviseresearch_lib"
crate-type = ["staticlib", "cdylib", "rlib"]

[build-dependencies]
tauri-build = { version = "2", features = [] }

[dependencies]
tauri = { version = "2", features = ["protocol-asset"] }
tauri-plugin-opener = "2"
tauri-plugin-dialog = "2"
tauri-plugin-fs = "2"
tauri-plugin-updater = "2"
tauri-plugin-process = "2"
serde = { version = "1", features = ["derive"] }
serde_json = "1"
rusqlite = { version = "0.32", features = ["bundled"] }
rusqlite_migration = "1.3"
thiserror = "2"
chrono = { version = "0.4", features = ["serde"] }
regex = "1"
once_cell = "1"
dirs = "5"
reqwest = { version = "0.12", default-features = false, features = ["json", "rustls-tls"] }
roxmltree = "0.20"
unicode-normalization = "0.1"
flate2 = "1"

[dev-dependencies]
tempfile = "3"

[profile.release]
codegen-units = 1
lto = true
opt-level = 3
panic = "abort"
strip = true
`;

const FILES = { packageJson: PACKAGE_JSON, tauriConf: TAURI_CONF, cargoToml: CARGO_TOML };

/** Asserts that `after` equals `before` except for exactly one line, which must equal `expectedLine`. */
function expectOnlyLineChanged(before: string, after: string, lineMatcher: RegExp, expectedLine: string) {
  const b = before.split("\n");
  const a = after.split("\n");
  expect(a.length).toBe(b.length);
  const idx = b.findIndex((l) => lineMatcher.test(l));
  expect(idx).toBeGreaterThanOrEqual(0);
  for (let i = 0; i < b.length; i++) {
    if (i === idx) expect(a[i]).toBe(expectedLine);
    else expect(a[i]).toBe(b[i]);
  }
  // Trailing newline preserved exactly.
  expect(after.endsWith("\n")).toBe(before.endsWith("\n"));
}

// ---------------------------------------------------------------------------
// computeVersion
// ---------------------------------------------------------------------------

describe("computeVersion", () => {
  it("uses the build number as the patch", () => {
    expect(computeVersion("0.1.0", 57)).toBe("0.1.57");
  });

  it("drops the existing patch rather than adding to it", () => {
    expect(computeVersion("2.3.9", 1)).toBe("2.3.1");
  });

  it("handles multi-digit major/minor and large run numbers", () => {
    expect(computeVersion("10.20.30", 123456)).toBe("10.20.123456");
  });

  it("drops a pre-release suffix", () => {
    expect(computeVersion("1.4.0-beta.2", 7)).toBe("1.4.7");
  });

  it("drops build metadata", () => {
    expect(computeVersion("1.4.0+abc", 7)).toBe("1.4.7");
  });

  it("drops pre-release and build metadata together", () => {
    expect(computeVersion("1.4.0-rc.1+sha.5114f85", 9)).toBe("1.4.9");
  });

  it.each(["", "1.2", "v1.2.3", "a.b.c", "1", "1.2.x", " ", "1..3", "1.2.3.4"])(
    "throws on invalid base %j",
    (base) => {
      expect(() => computeVersion(base, 5)).toThrow();
    },
  );

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    "throws on invalid build number %s",
    (n) => {
      expect(() => computeVersion("0.1.0", n)).toThrow();
    },
  );

  it("throws when the build number is not a number at all", () => {
    expect(() => computeVersion("0.1.0", undefined as unknown as number)).toThrow();
  });
});

// ---------------------------------------------------------------------------
// applyVersion
// ---------------------------------------------------------------------------

describe("applyVersion", () => {
  it("rewrites only the package.json top-level version line", () => {
    const out = applyVersion(FILES, "0.1.57");
    expectOnlyLineChanged(PACKAGE_JSON, out.packageJson, /^ {2}"version": /, '  "version": "0.1.57",');
  });

  it("rewrites only the tauri.conf.json top-level version line", () => {
    const out = applyVersion(FILES, "0.1.57");
    expectOnlyLineChanged(TAURI_CONF, out.tauriConf, /^ {2}"version": /, '  "version": "0.1.57",');
  });

  it("rewrites only [package].version in Cargo.toml, leaving dependency versions untouched", () => {
    const out = applyVersion(FILES, "0.1.57");
    expectOnlyLineChanged(CARGO_TOML, out.cargoToml, /^version = /, 'version = "0.1.57"');
    expect(out.cargoToml).toContain('serde = { version = "1", features = ["derive"] }');
    expect(out.cargoToml).toContain('tauri = { version = "2", features = ["protocol-asset"] }');
    expect(out.cargoToml).toContain('tauri-build = { version = "2", features = [] }');
    expect(out.cargoToml).toContain(
      'reqwest = { version = "0.12", default-features = false, features = ["json", "rustls-tls"] }',
    );
  });

  it("produces valid JSON whose only semantic change is the version", () => {
    const out = applyVersion(FILES, "3.4.5");
    expect(JSON.parse(out.packageJson)).toEqual({ ...JSON.parse(PACKAGE_JSON), version: "3.4.5" });
    expect(JSON.parse(out.tauriConf)).toEqual({ ...JSON.parse(TAURI_CONF), version: "3.4.5" });
  });

  it("returns all three files and does not mutate the input object", () => {
    const input = { ...FILES };
    const out = applyVersion(input, "0.1.2");
    expect(Object.keys(out).sort()).toEqual(["cargoToml", "packageJson", "tauriConf"]);
    expect(input).toEqual(FILES);
  });

  it("is idempotent", () => {
    const once = applyVersion(FILES, "0.1.57");
    expect(applyVersion(once, "0.1.57")).toEqual(once);
  });

  it("can be applied twice with different versions (CI runs on a fresh checkout, but be safe)", () => {
    const twice = applyVersion(applyVersion(FILES, "0.1.57"), "0.1.58");
    expect(twice).toEqual(applyVersion(FILES, "0.1.58"));
  });

  it("preserves CRLF line endings and tab indentation", () => {
    const crlf = {
      packageJson: PACKAGE_JSON.replace(/\n/g, "\r\n"),
      tauriConf: TAURI_CONF.replace(/ {2}/g, "\t"),
      cargoToml: CARGO_TOML.replace(/\n/g, "\r\n"),
    };
    const out = applyVersion(crlf, "1.0.9");
    expect(out.packageJson).toBe(crlf.packageJson.replace('"version": "0.1.0"', '"version": "1.0.9"'));
    expect(out.tauriConf).toBe(crlf.tauriConf.replace('"version": "0.1.0"', '"version": "1.0.9"'));
    expect(out.cargoToml).toBe(crlf.cargoToml.replace('version = "0.1.0"', 'version = "1.0.9"'));
  });

  it("does not touch rust-version or other *version keys inside [package]", () => {
    const cargo = CARGO_TOML.replace(
      'edition = "2021"',
      'edition = "2021"\nrust-version = "1.77"\nlicense-version = "9.9.9"',
    );
    const out = applyVersion({ ...FILES, cargoToml: cargo }, "0.1.57");
    expect(out.cargoToml).toBe(cargo.replace('version = "0.1.0"', 'version = "0.1.57"'));
    expect(out.cargoToml).toContain('rust-version = "1.77"');
    expect(out.cargoToml).toContain('license-version = "9.9.9"');
  });

  it("does not touch bare `version = ` lines in dependency tables, even before [package]", () => {
    const cargo =
      '[dependencies.serde]\nversion = "1"\nfeatures = ["derive"]\n\n' +
      CARGO_TOML +
      '\n[dependencies.foo]\nversion = "0.3.1"\n';
    const out = applyVersion({ ...FILES, cargoToml: cargo }, "0.1.57");
    expect(out.cargoToml).toBe(
      cargo.replace('[package]\nname = "prereviseresearch"\nversion = "0.1.0"', '[package]\nname = "prereviseresearch"\nversion = "0.1.57"'),
    );
    expect(out.cargoToml).toContain('[dependencies.serde]\nversion = "1"\n');
    expect(out.cargoToml).toContain('[dependencies.foo]\nversion = "0.3.1"\n');
  });

  it("does not touch nested \"version\" keys in tauri.conf.json, only the top-level one", () => {
    const conf = TAURI_CONF.replace(
      '"plugins": {',
      '"plugins": {\n    "something": {\n      "version": "9.9.9"\n    },',
    );
    const out = applyVersion({ ...FILES, tauriConf: conf }, "0.1.57");
    const parsed = JSON.parse(out.tauriConf);
    expect(parsed.version).toBe("0.1.57");
    expect(parsed.plugins.something.version).toBe("9.9.9");
  });

  it("does not touch a nested \"version\" in package.json that appears before the top-level one", () => {
    const pkg = PACKAGE_JSON.replace(
      '  "private": true,\n',
      '  "private": true,\n  "engines": {\n    "version": "7.7.7"\n  },\n',
    );
    const out = applyVersion({ ...FILES, packageJson: pkg }, "0.1.57");
    const parsed = JSON.parse(out.packageJson);
    expect(parsed.version).toBe("0.1.57");
    expect(parsed.engines.version).toBe("7.7.7");
  });

  it("works on the real repo manifests on disk", () => {
    const real = {
      packageJson: readFileSync(path.join(repoRoot, "package.json"), "utf8"),
      tauriConf: readFileSync(path.join(repoRoot, "src-tauri/tauri.conf.json"), "utf8"),
      cargoToml: readFileSync(path.join(repoRoot, "src-tauri/Cargo.toml"), "utf8"),
    };
    const out = applyVersion(real, "0.1.9999");
    expect(JSON.parse(out.packageJson).version).toBe("0.1.9999");
    expect(JSON.parse(out.tauriConf).version).toBe("0.1.9999");
    const pkgSection = out.cargoToml.split(/^(?=\[)/m).find((s) => s.startsWith("[package]")) ?? "";
    expect(pkgSection).toMatch(/^version = "0\.1\.9999"\r?$/m);
    expect(out.cargoToml.match(/0\.1\.9999/g)).toHaveLength(1);
    // Size changes only by the version-string delta in each file.
    const oldPkgVersion = JSON.parse(real.packageJson).version as string;
    const oldConfVersion = JSON.parse(real.tauriConf).version as string;
    expect(out.packageJson.length - real.packageJson.length).toBe("0.1.9999".length - oldPkgVersion.length);
    expect(out.tauriConf.length - real.tauriConf.length).toBe("0.1.9999".length - oldConfVersion.length);
  });

  it.each(["1.2", "1.2.3-rc", "1.2.3+build", "v1.2.3", "", "a.b.c", "1.2.3.4", " 1.2.3"])(
    "throws on invalid version %j",
    (v) => {
      expect(() => applyVersion(FILES, v)).toThrow();
    },
  );

  it("throws when package.json has no version field", () => {
    const pkg = PACKAGE_JSON.replace('  "version": "0.1.0",\n', "");
    expect(() => applyVersion({ ...FILES, packageJson: pkg }, "0.1.5")).toThrow();
  });

  it("throws when tauri.conf.json has no version field", () => {
    const conf = TAURI_CONF.replace('  "version": "0.1.0",\n', "");
    expect(() => applyVersion({ ...FILES, tauriConf: conf }, "0.1.5")).toThrow();
  });

  it("throws when Cargo.toml [package] has no version (dependency versions don't count)", () => {
    const cargo = CARGO_TOML.replace('version = "0.1.0"\n', "");
    expect(() => applyVersion({ ...FILES, cargoToml: cargo }, "0.1.5")).toThrow();
  });

  it("throws when Cargo.toml has no [package] table", () => {
    expect(() => applyVersion({ ...FILES, cargoToml: '[dependencies]\nserde = "1"\n' }, "0.1.5")).toThrow();
  });

  it("throws on empty manifests", () => {
    expect(() => applyVersion({ ...FILES, packageJson: "" }, "0.1.5")).toThrow();
    expect(() => applyVersion({ ...FILES, tauriConf: "" }, "0.1.5")).toThrow();
    expect(() => applyVersion({ ...FILES, cargoToml: "" }, "0.1.5")).toThrow();
  });
});

// ---------------------------------------------------------------------------
// setUpdaterEndpoint
// ---------------------------------------------------------------------------

describe("setUpdaterEndpoint", () => {
  const ENDPOINT = "https://github.com/octo/prereviseresearch/releases/latest/download/latest.json";

  it("sets exactly one endpoint for the repo", () => {
    const out = JSON.parse(setUpdaterEndpoint(TAURI_CONF, "octo/prereviseresearch"));
    expect(out.plugins.updater.endpoints).toEqual([ENDPOINT]);
  });

  it("replaces several existing endpoints with exactly one", () => {
    const conf = JSON.parse(TAURI_CONF);
    conf.plugins.updater.endpoints = ["https://a.example/latest.json", "https://b.example/latest.json"];
    const out = JSON.parse(setUpdaterEndpoint(JSON.stringify(conf), "octo/prereviseresearch"));
    expect(out.plugins.updater.endpoints).toEqual([ENDPOINT]);
  });

  it("adds endpoints when the updater section has none", () => {
    const conf = JSON.parse(TAURI_CONF);
    delete conf.plugins.updater.endpoints;
    const out = JSON.parse(setUpdaterEndpoint(JSON.stringify(conf), "octo/prereviseresearch"));
    expect(out.plugins.updater.endpoints).toEqual([ENDPOINT]);
  });

  it("preserves every other key and value, including the pubkey and key order", () => {
    const before = JSON.parse(TAURI_CONF);
    const after = JSON.parse(setUpdaterEndpoint(TAURI_CONF, "octo/prereviseresearch"));
    const expected = structuredClone(before);
    expected.plugins.updater.endpoints = [ENDPOINT];
    expect(after).toEqual(expected);
    expect(Object.keys(after)).toEqual(Object.keys(before));
    expect(Object.keys(after.bundle)).toEqual(Object.keys(before.bundle));
    expect(Object.keys(after.plugins.updater)).toEqual(Object.keys(before.plugins.updater));
    expect(after.plugins.updater.pubkey).toBe(PUBKEY);
  });

  it("outputs 2-space-indented JSON with a single trailing newline", () => {
    const out = setUpdaterEndpoint(TAURI_CONF, "octo/prereviseresearch");
    const expected = JSON.parse(TAURI_CONF);
    expected.plugins.updater.endpoints = [ENDPOINT];
    expect(out).toBe(JSON.stringify(expected, null, 2) + "\n");
    expect(out.endsWith("\n")).toBe(true);
    expect(out.endsWith("\n\n")).toBe(false);
  });

  it("normalises minified input to 2-space JSON", () => {
    const minified = JSON.stringify(JSON.parse(TAURI_CONF));
    const out = setUpdaterEndpoint(minified, "octo/prereviseresearch");
    expect(out).toBe(setUpdaterEndpoint(TAURI_CONF, "octo/prereviseresearch"));
  });

  it("accepts letters, digits, '-', '_' and '.' in owner and name (mixed case)", () => {
    const out = JSON.parse(setUpdaterEndpoint(TAURI_CONF, "Octo-Org_1/Pre.Revise-Research_2"));
    expect(out.plugins.updater.endpoints).toEqual([
      "https://github.com/Octo-Org_1/Pre.Revise-Research_2/releases/latest/download/latest.json",
    ]);
  });

  it.each([
    "",
    "noslash",
    "a/b/c",
    "a b/c",
    "../x",
    'owner/na"me',
    "owner/",
    "/name",
    "/",
    "owner/name\n",
    " owner/name",
    "owner/name?x=1",
    "owner/name#frag",
    "https://github.com/owner/name",
    "owner\\name",
    "ówner/name",
  ])("throws on invalid repo %j", (repo) => {
    expect(() => setUpdaterEndpoint(TAURI_CONF, repo)).toThrow();
  });

  it("throws when the config has no plugins section", () => {
    const conf = JSON.parse(TAURI_CONF);
    delete conf.plugins;
    expect(() => setUpdaterEndpoint(JSON.stringify(conf), "octo/prereviseresearch")).toThrow();
  });

  it("throws when plugins exists but has no updater section", () => {
    const conf = JSON.parse(TAURI_CONF);
    delete conf.plugins.updater;
    conf.plugins.other = {};
    expect(() => setUpdaterEndpoint(JSON.stringify(conf), "octo/prereviseresearch")).toThrow();
  });

  it("throws on invalid JSON", () => {
    expect(() => setUpdaterEndpoint("{ not json", "octo/prereviseresearch")).toThrow();
    expect(() => setUpdaterEndpoint("", "octo/prereviseresearch")).toThrow();
  });
});
