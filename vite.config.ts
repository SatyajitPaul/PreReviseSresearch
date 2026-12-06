/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

const host = process.env.TAURI_DEV_HOST;

// https://tauri.app/start/frontend/vite/
export default defineConfig(() => ({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1421 } : undefined,
    // Agent worktrees and graphify outputs live in the repo; never watch or test them from main.
    watch: { ignored: ["**/src-tauri/**", "**/.claude/**", "**/.agents/**", "**/.codex/**", "**/graphify-out/**"] },
  },
  build: { target: "es2022" },
  test: { exclude: ["**/node_modules/**", "**/dist/**", "**/.claude/**", "**/.agents/**", "**/.codex/**", "**/graphify-out/**", "**/src-tauri/**"] },
}));
