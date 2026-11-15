import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

// Forge serves the page from a folder of its own, so every address in it is relative. `npm run dev` swaps Forge's
// bridge for one that asks dev/server.mjs, so the page can be worked on outside Jira.
export default defineConfig(({ command }) => ({
  base: "./",
  plugins: [react()],
  resolve: { alias: command === "serve" ? { "@forge/bridge": fileURLToPath(new URL("./dev/bridge.js", import.meta.url)) } : {} },
  server: { port: 5199, strictPort: true, proxy: { "/invoke": "http://127.0.0.1:5198" } },
  build: { chunkSizeWarningLimit: 2000 },
}));
