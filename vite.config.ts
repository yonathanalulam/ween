import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
export default defineConfig(({ mode }) => ({
  build: { outDir: mode === "ios" ? "dist-ios" : "dist" },
  plugins: [
    react(),
    {
      name: "ween-native-security",
      transformIndexHtml(html) {
        if (mode !== "ios") return html;
        return html.replace(
          "<head>",
          `<head>\n<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; script-src-attr 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'self'; font-src 'self'">`,
        );
      },
    },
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
}));
