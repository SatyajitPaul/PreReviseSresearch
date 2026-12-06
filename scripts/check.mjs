#!/usr/bin/env node
/**
 * Full pre-push verification matching .github/workflows/ci.yml:
 *   Frontend: tsc --noEmit, vitest run, vite build
 *   Backend:  cargo test, cargo clippy --all-targets -- -D warnings
 *
 * Usage:
 *   pnpm check            # run BOTH frontend and backend (required before git push)
 *   pnpm check --frontend # frontend checks only
 *   pnpm check --backend  # backend checks only
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TAURI_DIR = path.join(ROOT, 'src-tauri');
const IS_WIN = process.platform === 'win32';

const args = new Set(process.argv.slice(2));
const onlyFrontend = args.has('--frontend') && !args.has('--backend');
const onlyBackend = args.has('--backend') && !args.has('--frontend');
const runFrontend = !onlyBackend;
const runBackend = !onlyFrontend;

function binPath(name) {
  const exe = IS_WIN ? `${name}.cmd` : name;
  const local = path.join(ROOT, 'node_modules', '.bin', exe);
  return existsSync(local) ? local : exe;
}

function findVcvars64() {
  if (!IS_WIN) return null;
  const roots = [
    process.env['ProgramFiles'],
    process.env['ProgramFiles(x86)'],
    'C:\\Program Files',
    'C:\\Program Files (x86)',
  ].filter(Boolean);
  const years = ['2022', '2019'];
  const editions = ['BuildTools', 'Community', 'Professional', 'Enterprise'];
  for (const r of roots) {
    for (const y of years) {
      for (const e of editions) {
        const candidate = path.join(r, 'Microsoft Visual Studio', y, e, 'VC', 'Auxiliary', 'Build', 'vcvars64.bat');
        if (existsSync(candidate)) return candidate;
      }
    }
  }
  return null;
}

function runStep(label, command, cmdArgs, cwd = ROOT) {
  console.log(`\n==> ${label}`);
  const res =
    IS_WIN && command.endsWith('.cmd')
      ? spawnSync('cmd.exe', ['/d', '/s', '/c', `"${command}" ${cmdArgs.join(' ')}`], {
          cwd,
          stdio: 'inherit',
          windowsVerbatimArguments: true,
        })
      : spawnSync(command, cmdArgs, {
          cwd,
          stdio: 'inherit',
        });
  if (res.error) {
    console.error(`FAILED (${label}): ${res.error.message}`);
    process.exit(1);
  }
  if ((res.status ?? 1) !== 0) {
    console.error(`FAILED (${label}) with exit code ${res.status}`);
    process.exit(res.status ?? 1);
  }
}

function runCargoStep(label, cargoArgs, vcvars) {
  console.log(`\n==> ${label}`);
  let res;
  if (IS_WIN && vcvars) {
    const cmdLine = `"call "${vcvars}" >nul && cargo ${cargoArgs.join(' ')}"`;
    res = spawnSync('cmd.exe', ['/d', '/s', '/c', cmdLine], {
      cwd: TAURI_DIR,
      stdio: 'inherit',
      windowsVerbatimArguments: true,
    });
  } else {
    res = spawnSync('cargo', cargoArgs, {
      cwd: TAURI_DIR,
      stdio: 'inherit',
    });
  }
  if (res.error) {
    console.error(`FAILED (${label}): ${res.error.message}`);
    process.exit(1);
  }
  if ((res.status ?? 1) !== 0) {
    console.error(`FAILED (${label}) with exit code ${res.status}`);
    process.exit(res.status ?? 1);
  }
}

if (runFrontend) {
  runStep('Frontend: TypeScript typecheck (tsc --noEmit)', binPath('tsc'), ['--noEmit']);
  runStep('Frontend: Unit tests (vitest run)', binPath('vitest'), ['run']);
  runStep('Frontend: Production build (vite build)', binPath('vite'), ['build']);
}

if (runBackend) {
  const vcvars = findVcvars64();
  runCargoStep('Backend: Rust unit tests (cargo test)', ['test'], vcvars);
  runCargoStep(
    'Backend: Clippy lints (cargo clippy --all-targets -- -D warnings)',
    ['clippy', '--all-targets', '--', '-D', 'warnings'],
    vcvars,
  );
}

console.log('\nAll checks passed.');
