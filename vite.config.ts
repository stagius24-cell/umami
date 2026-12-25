import path from "node:path";
import { defineConfig } from "vite";
import { execFileSync } from "node:child_process";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { cloudflare } from "@cloudflare/vite-plugin";

import { versionHistory } from "./version-history.mjs";

export default defineConfig({
  define: {
    __UMAMI_VERSION_HISTORY__: JSON.stringify(versionHistory),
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
