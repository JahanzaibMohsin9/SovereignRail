import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import offlineCache from "./scripts/offline-cache.mjs";
export default defineConfig({
  plugins: [react(), offlineCache()],
  server: {
    port: 5173,
    fs: {
      allow: [".."],
      deny: [
        ".env",
        ".env.*",
        "**/.git/**",
        "**/docs/internal/**",
        "**/relayer/data/**",
        "**/*.key",
        "**/*.pem",
      ],
    },
  },
  build: { target: "es2022", chunkSizeWarningLimit: 1300 },
});
