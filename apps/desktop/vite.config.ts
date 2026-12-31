import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  server: { port: 1420, strictPort: true, watch: { ignored: ["**/src-tauri/**"] } },
  build: {
    // Windows keeps the WebView2 runtime up to date by itself. The other is that of macOS 14.
    target: process.platform === "darwin" ? "safari17" : "chrome140",
    rolldownOptions: { input: ["index.html", "hud.html", "panel.html", "preview.html"] },
  },
});
