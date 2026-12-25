import path from "node:path";
import { defineConfig } from "vite";
import { execFileSync } from "node:child_process";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { cloudflare } from "@cloudflare/vite-plugin";

type VersionEntry = { sha: string; date: string; summary: string };

function getVersionHistory(): VersionEntry[] {
  try {
    return execFileSync(
      "git",
      ["log", "-10", "--date=short", "--format=%h%x1f%ad%x1f%s"],
      { encoding: "utf8" },
    )
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [sha, date, summary] = line.split("\x1f");
        return { sha: sha ?? "", date: date ?? "", summary: summary ?? "" };
      });
  } catch {
    return [];
  }
}

export default defineConfig({
  define: {
    __UMAMI_VERSION_HISTORY__: JSON.stringify(getVersionHistory()),
  },
  optimizeDeps: { include: ["zod"] },
  plugins: [
    react(),
    tailwindcss(),
    cloudflare({ viteEnvironment: { name: "worker" } }),
  ],
  resolve: {
    alias: {
      "@shared": path.resolve(__dirname, "./shared"),
      "@": path.resolve(__dirname, "./src"),
    },
  },
  environments: {
    worker: {
      build: {
        sourcemap: true,
      },
    },
  },
});
