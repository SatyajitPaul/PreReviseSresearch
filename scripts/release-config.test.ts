// Guardrails for the M8 release setup (docs/contracts/m8-release.md). These read the real repo files.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
const p = (...parts: string[]) => path.join(root, ...parts);
const readJson = (rel: string) => JSON.parse(readFileSync(p(rel), "utf8"));
const readText = (rel: string) => readFileSync(p(rel), "utf8");

const CONTRACT_PUBKEY =
  "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IEVFNjc3Qjc2RjI1QTcxQ0UKUldUT2NWcnlkbnRuN24rVzZuUTBTRzNKVnJMVXBFUmcyNzMyZUN5Y1lhVWIxeEViTEJrMEZpYU8K";

const asArray = (v: unknown): string[] => (Array.isArray(v) ? v : typeof v === "string" ? [v] : []);

// ---------------------------------------------------------------------------
// Minimal YAML helpers (no dependency): indentation-based block extraction.
// ---------------------------------------------------------------------------

const indentOf = (line: string) => line.length - line.trimStart().length;

/** Returns the lines nested under the first line matching `header` (by indentation), header excluded. */
function blockUnder(lines: string[], header: RegExp, from = 0): string[] {
  const start = lines.findIndex((l, i) => i >= from && header.test(l));
  if (start < 0) return [];
  const base = indentOf(lines[start]);
  const out: string[] = [];
  for (let i = start + 1; i < lines.length; i++) {
    const l = lines[i];
    if (l.trim() === "" || l.trimStart().startsWith("#")) {
      out.push(l);
      continue;
    }
    if (indentOf(l) <= base) break;
    out.push(l);
  }
  return out;
}

/** Collects list items from a `key:` value that is either inline `[a, b]` or a `- item` block. */
function listValue(lines: string[], key: RegExp): string[] {
  const idx = lines.findIndex((l) => key.test(l));
  if (idx < 0) return [];
  const inline = lines[idx].split(":").slice(1).join(":").trim();
  const clean = (s: string) => s.replace(/#.*$/, "").trim().replace(/^['"]|['"]$/g, "");
  if (inline.startsWith("[")) {
    return inline.replace(/[[\]]/g, "").split(",").map(clean).filter(Boolean);
  }
  if (inline && !inline.startsWith("#")) return [clean(inline)];
  return blockUnder(lines, key, idx)
    .map((l) => l.trim())
    .filter((l) => l.startsWith("- "))
    .map((l) => clean(l.slice(2)));
}

/** The `steps` list item (as lines) that contains `marker`. */
function stepContaining(lines: string[], marker: RegExp): string[] {
  const at = lines.findIndex((l) => marker.test(l));
  if (at < 0) return [];
  // Walk back to the "- " that starts this step.
  let start = at;
  while (start > 0 && !/^\s*-\s/.test(lines[start])) start--;
  const dashIndent = indentOf(lines[start]);
  const out = [lines[start]];
  for (let i = start + 1; i < lines.length; i++) {
    const l = lines[i];
    if (l.trim() === "") {
      out.push(l);
      continue;
    }
    if (indentOf(l) <= dashIndent) break;
    out.push(l);
  }
  return out;
}

// ---------------------------------------------------------------------------
// tauri.conf.json
// ---------------------------------------------------------------------------

describe("src-tauri/tauri.conf.json", () => {
  const conf = readJson("src-tauri/tauri.conf.json");

  it("creates updater artifacts", () => {
    expect(conf.bundle.createUpdaterArtifacts).toBe(true);
  });

  it("uses the contract's updater public key exactly", () => {
    expect(conf.plugins?.updater?.pubkey).toBe(CONTRACT_PUBKEY);
  });

  it("has at least one updater endpoint and every one points at latest.json of a GitHub release", () => {
    const endpoints = asArray(conf.plugins?.updater?.endpoints);
    expect(endpoints.length).toBeGreaterThan(0);
    for (const e of endpoints) {
      expect(e).toMatch(/^https:\/\/github\.com\/[^/]+\/[^/]+\/releases\/latest\/download\/latest\.json$/);
    }
  });

  it("bundles app, dmg and nsis, and no Linux formats", () => {
    const targets = asArray(conf.bundle.targets);
    expect(targets).not.toContain("all");
    for (const t of ["app", "dmg", "nsis"]) expect(targets).toContain(t);
    for (const t of ["deb", "rpm", "appimage"]) expect(targets).not.toContain(t);
  });

  it("bundles the Tectonic sidecar", () => {
    expect(asArray(conf.bundle.externalBin)).toContain("binaries/tectonic");
  });

  it("uses ad-hoc macOS signing and a minimum macOS version", () => {
    expect(conf.bundle.macOS?.signingIdentity).toBe("-");
    expect(conf.bundle.macOS?.minimumSystemVersion).toBe("11.0");
  });

  it("installs per-user on Windows so updates need no admin rights", () => {
    expect(conf.bundle.windows?.nsis?.installMode).toBe("currentUser");
  });

  it("runs the Windows updater in passive mode", () => {
    expect(conf.plugins?.updater?.windows?.installMode).toBe("passive");
  });

  it("lists icons that all exist on disk, including .icns and .ico", () => {
    const icons = asArray(conf.bundle.icon);
    expect(icons.length).toBeGreaterThan(0);
    for (const icon of icons) {
      expect(existsSync(p("src-tauri", icon)), `missing icon ${icon}`).toBe(true);
    }
    expect(icons.some((i) => i.endsWith(".icns"))).toBe(true);
    expect(icons.some((i) => i.endsWith(".ico"))).toBe(true);
  });

  it("has a top-level MAJOR.MINOR.PATCH version that matches package.json", () => {
    const pkg = readJson("package.json");
    expect(conf.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(conf.version).toBe(pkg.version);
  });
});

describe("src-tauri/Cargo.toml", () => {
  const cargo = readText("src-tauri/Cargo.toml");

  it("depends on the updater and process plugins", () => {
    expect(cargo).toMatch(/^tauri-plugin-updater\s*=/m);
    expect(cargo).toMatch(/^tauri-plugin-process\s*=/m);
  });
});

// ---------------------------------------------------------------------------
// Capabilities
// ---------------------------------------------------------------------------

describe("src-tauri/capabilities/default.json", () => {
  const cap = readJson("src-tauri/capabilities/default.json");
  const perms: string[] = (cap.permissions ?? []).map((x: unknown) =>
    typeof x === "string" ? x : (x as { identifier: string }).identifier,
  );

  it("grants the updater and process-restart permissions", () => {
    expect(perms).toContain("updater:default");
    expect(perms).toContain("process:allow-restart");
  });

  it("still allows opening URLs (releases page link)", () => {
    expect(perms).toContain("opener:default");
  });
});

// ---------------------------------------------------------------------------
// Workflows
// ---------------------------------------------------------------------------

describe(".github/workflows/release.yml", () => {
  const file = ".github/workflows/release.yml";

  it("exists", () => {
    expect(existsSync(p(file))).toBe(true);
  });

  const text = existsSync(p(file)) ? readText(file) : "";
  const lines = text.split(/\r?\n/);

  it("triggers on push to main and master, and on workflow_dispatch", () => {
    const on = blockUnder(lines, /^(on|"on"|'on'):\s*$/);
    expect(on.length).toBeGreaterThan(0);
    const push = blockUnder(on, /^\s+push:\s*$/);
    const branches = listValue(push, /^\s+branches:/);
    expect(branches).toContain("main");
    expect(branches).toContain("master");
    expect(on.some((l) => /^\s+workflow_dispatch:/.test(l))).toBe(true);
  });

  it("does not also trigger on pull requests (ci.yml covers those)", () => {
    const on = blockUnder(lines, /^(on|"on"|'on'):\s*$/);
    expect(on.some((l) => /^\s+pull_request(_target)?:/.test(l))).toBe(false);
  });

  it("can write releases and serialises runs", () => {
    expect(text).toMatch(/^\s*contents:\s*write\s*$/m);
    expect(text).toMatch(/^concurrency:/m);
  });

  it("builds a matrix covering both macOS architectures and Windows x64", () => {
    const matrix = blockUnder(lines, /^\s+matrix:\s*$/).join("\n");
    expect(matrix).toContain("aarch64-apple-darwin");
    expect(matrix).toContain("x86_64-apple-darwin");
    expect(matrix).toContain("x86_64-pc-windows-msvc");
    expect(matrix).toMatch(/macos-/);
    expect(matrix).toMatch(/windows-/);
  });

  it("has no Linux build target", () => {
    const matrix = blockUnder(lines, /^\s+matrix:\s*$/).join("\n");
    expect(matrix).not.toMatch(/ubuntu|linux/i);
    expect(text).not.toMatch(/unknown-linux|appimage|\.deb\b/i);
  });

  it("uses tauri-action with the updater signing key, uploading to the draft release", () => {
    expect(text).toMatch(/uses:\s*tauri-apps\/tauri-action@/);
    expect(text).toMatch(/\$\{\{\s*secrets\.TAURI_SIGNING_PRIVATE_KEY\s*\}\}/);
    expect(text).toMatch(/\$\{\{\s*secrets\.TAURI_SIGNING_PRIVATE_KEY_PASSWORD\s*\}\}/);
    expect(text).toMatch(/releaseId:/);
  });

  it("does not let parallel tauri-action jobs write latest.json (race)", () => {
    const step = stepContaining(lines, /uses:\s*tauri-apps\/tauri-action@/).join("\n");
    expect(step).toMatch(/^\s*includeUpdaterJson:\s*false\s*(#.*)?$/m);
    expect(text).not.toMatch(/includeUpdaterJson:\s*true/);
  });

  it("builds latest.json in the publish job from the signed assets of all three platforms", () => {
    const publish = blockUnder(lines, /^ {2}publish:\s*$/).join("\n");
    expect(publish).not.toBe("");
    expect(publish).toContain("latest.json");
    for (const key of ["darwin-aarch64", "darwin-x86_64", "windows-x86_64"]) {
      expect(publish).toContain(key);
    }
    expect(publish).toContain(".sig");
  });

  it("only creates releases from main or master", () => {
    const job = blockUnder(lines, /^ {2}create-release:\s*$/);
    const jobIf = job.find((l) => /^ {4}if:/.test(l)) ?? "";
    expect(jobIf).toMatch(/github\.ref\s*==\s*['"]refs\/heads\/main['"]/);
    expect(jobIf).toMatch(/github\.ref\s*==\s*['"]refs\/heads\/master['"]/);
  });

  it("sets the version and updater endpoint, and fetches Tectonic, before building", () => {
    expect(text).toMatch(
      /node\s+scripts\/set-version\.mjs\s+.*--repo(?:\s+|=)["']?\$\{\{\s*github\.repository\s*\}\}["']?/,
    );
    expect(text).toMatch(/node\s+scripts\/fetch-tectonic\.mjs/);
    expect(text).toMatch(/github\.run_number/);
  });

  it("does not pass possibly-empty OS signing secrets straight into the tauri-action step", () => {
    const step = stepContaining(lines, /uses:\s*tauri-apps\/tauri-action@/).join("\n");
    expect(step).not.toBe("");
    expect(step).not.toMatch(/secrets\.(APPLE_|WINDOWS_CERTIFICATE)/);
  });

  it("exports OS signing secrets via GITHUB_ENV (only when set)", () => {
    expect(text).toMatch(/GITHUB_ENV/);
    expect(text).toMatch(/APPLE_CERTIFICATE/);
    expect(text).toMatch(/WINDOWS_CERTIFICATE/);
  });

  it("never embeds a key literal (secrets come only from ${{ secrets.* }})", () => {
    expect(text).not.toMatch(/TAURI_SIGNING_PRIVATE_KEY:\s*['"]?[A-Za-z0-9+/=]{40,}/);
  });
});

describe(".github/workflows/ci.yml", () => {
  const file = ".github/workflows/ci.yml";

  it("exists", () => {
    expect(existsSync(p(file))).toBe(true);
  });

  it("runs on pull requests and checks the frontend and Rust", () => {
    const text = existsSync(p(file)) ? readText(file) : "";
    expect(text).toMatch(/pull_request/);
    expect(text).toMatch(/tsc --noEmit/);
    expect(text).toMatch(/pnpm test/);
    expect(text).toMatch(/cargo test/);
    expect(text).toMatch(/cargo clippy/);
  });
});

// ---------------------------------------------------------------------------
// Security: no minisign/rsign private key anywhere in the repo
// ---------------------------------------------------------------------------

/** Tracked files via git; falls back to a filesystem walk if git isn't available. */
function repoFiles(): string[] {
  const skip = (rel: string) =>
    rel.split(/[\\/]/).some((seg) => seg === "node_modules" || seg === "target" || seg.startsWith("target-") || seg === ".git" || seg === "dist");
  try {
    const out = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
    return out.split("\0").filter((f) => f && !skip(f));
  } catch {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const abs = path.join(dir, name);
        const rel = path.relative(root, abs);
        if (skip(rel) || rel.startsWith(".claude")) continue;
        const st = statSync(abs);
        if (st.isDirectory()) walk(abs);
        else files.push(rel);
      }
    };
    walk(root);
    return files;
  }
}

describe("security", () => {
  // All needles are assembled at runtime so this file (or any copy of it) never contains them verbatim.
  const SECRET = "secret" + " key";
  const plainHeader = new RegExp(`untrusted comment:[^\\n]*${SECRET}`, "i");
  // Tauri stores the key file base64-encoded, so also look for the base64 of the full header line
  // (both headers are a multiple of 3 bytes long, so their encoding is a stable prefix).
  const b64Headers = ["rsign", "minisign"].map((tool) =>
    Buffer.from(`untrusted comment: ${tool} encrypted ${SECRET}`).toString("base64"),
  );

  it("no tracked or untracked file contains a minisign/rsign private key", () => {
    const self = path.relative(root, fileURLToPath(import.meta.url));
    const offenders: string[] = [];
    for (const rel of repoFiles()) {
      if (rel === self) continue;
      const abs = p(rel);
      let buf: Buffer;
      try {
        if (!statSync(abs).isFile() || statSync(abs).size > 5 * 1024 * 1024) continue;
        buf = readFileSync(abs);
      } catch {
        continue;
      }
      if (buf.includes(0)) continue; // binary
      const text = buf.toString("utf8");
      if (plainHeader.test(text) || b64Headers.some((h) => text.includes(h))) {
        offenders.push(rel);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("does not track *.key files", () => {
    expect(repoFiles().filter((f) => /\.key$/i.test(f))).toEqual([]);
  });
});
