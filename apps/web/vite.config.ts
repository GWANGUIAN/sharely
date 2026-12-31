import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { themes } from "@sharely/tokens";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { build, defineConfig, type Plugin } from "vite";
import { isRuntimeFile } from "./sw/routes.ts";

/** The first Safari with notifications for apps on the Home Screen. */
const target = "safari16.4";

const icons = ["apple-touch-icon.png", "favicon.svg", "pwa-192.png", "pwa-512.png"];
const maskable = "pwa-maskable-512.png";
const icon = (name: string, size: number, purpose = "any") => ({
  src: `/${name}`,
  sizes: `${size}x${size}`,
  type: "image/png",
  purpose,
});
const manifest = {
  id: "/",
  name: "Sharely",
  short_name: "Sharely",
  start_url: "/",
  scope: "/",
  display: "standalone",
  background_color: themes.dark.bg,
  theme_color: themes.dark.bg,
  icons: [icon("pwa-192.png", 192), icon("pwa-512.png", 512), icon(maskable, 512, "maskable")],
};

/** What the Home Screen needs, under names that never change. */
const homeScreen: Plugin = {
  name: "home-screen",
  apply: "build",
  // The page would be white until its stylesheet is there.
  transformIndexHtml: () => [
    { tag: "style", children: `html{background:${themes.dark.bg}}`, injectTo: "head-prepend" },
  ],
  generateBundle() {
    const source = JSON.stringify(manifest);
    this.emitFile({ type: "asset", fileName: "manifest.webmanifest", source });
    for (const name of [...icons, maskable]) {
      const path = fileURLToPath(import.meta.resolve(`@sharely/brand/icons/${name}`));
      this.emitFile({ type: "asset", fileName: name, source: readFileSync(path) });
    }
  },
};

/**
 * Builds the service worker once the names of all files are known. It is a single file: iOS has lost
 * workers whose imports it could not find again.
 */
const serviceWorker: Plugin = {
  name: "service-worker",
  apply: "build",
  async writeBundle({ dir }, bundle) {
    const hash = createHash("sha256");
    for (const [name, file] of Object.entries(bundle).sort(([a], [b]) => (a < b ? -1 : 1))) {
      hash.update(name).update(file.type === "chunk" ? file.code : file.source);
    }
    const files = Object.keys(bundle)
      .filter((name) => !name.endsWith(".html") && !name.endsWith(".map"))
      .map((name) => `/${name}`)
      .filter((path) => !isRuntimeFile(path));
    await build({
      configFile: false,
      logLevel: "warn",
      publicDir: false,
      define: {
        __VERSION__: JSON.stringify(hash.digest("hex").slice(0, 12)),
        __FILES__: JSON.stringify(files),
      },
      build: {
        target,
        outDir: dir ?? "dist",
        emptyOutDir: false,
        rolldownOptions: {
          input: fileURLToPath(new URL("./sw/sw.ts", import.meta.url)),
          output: { format: "iife", entryFileNames: "sw.js" },
        },
      },
    });
  },
};

/** What has to arrive before the first screen of a new app, see docs/architecture/code-quality.md. */
const FIRST_SCRIPTS = ["src/main.ts", "src/app.tsx", "features/src/app/start-flow.tsx"];
const FIRST_SCRIPTS_BYTES = 200_000;

const sizeLimit: Plugin = {
  name: "size-limit",
  apply: "build",
  generateBundle(_, bundle) {
    const chunks = Object.values(bundle).filter((file) => file.type === "chunk");
    const needed = new Set<(typeof chunks)[number]>();
    const add = (chunk: (typeof chunks)[number] | undefined) => {
      if (!chunk || needed.has(chunk)) return;
      needed.add(chunk);
      for (const name of chunk.imports) add(chunks.find(({ fileName }) => fileName === name));
    };
    for (const name of FIRST_SCRIPTS) {
      const chunk = chunks.find(({ moduleIds }) => moduleIds.some((id) => id.endsWith(name)));
      if (!chunk) this.error(`there is no script with ${name}`);
      add(chunk);
    }
    const bytes = [...needed].reduce((sum, { code }) => sum + gzipSync(code).length, 0);
    const size = `the first screen needs ${Math.round(bytes / 1000)} KB of scripts`;
    if (bytes > FIRST_SCRIPTS_BYTES) this.error(size);
    this.info(size);
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss(), homeScreen, sizeLimit, serviceWorker],
  // A small picture inside a file would need its own rule in the content security policy.
  build: { target, assetsInlineLimit: 0 },
});
