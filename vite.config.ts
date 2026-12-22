import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
export default defineConfig({
  plugins: [
    react(),
    {
      name: "ween-offline-shell",
      generateBundle(_, bundle) {
        const assets = Object.values(bundle)
          .filter((file) => /\.(js|css|woff2?|wasm)$/.test(file.fileName))
          .map((file) => `/${file.fileName}`);
        const shell = [
          "/index.html",
          "/theme-init.js",
          "/icon.svg",
          "/icon-192.png",
          "/icon-512.png",
          "/manifest.webmanifest",
          ...assets,
        ];
        const template = fs.readFileSync(
          new URL("./src/service-worker.js", import.meta.url),
          "utf8",
        );
        this.emitFile({
          type: "asset",
          fileName: "sw.js",
          source: template
            .replace("__VERSION__", Date.now().toString())
            .replace("__ASSETS__", JSON.stringify(shell)),
        });
      },
    },
  ],
  server: { proxy: { "/api": "http://127.0.0.1:3001" } },
});
