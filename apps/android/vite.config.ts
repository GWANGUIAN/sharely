import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // The WebView is updated like an app. `Bridge.attach` checks what we need from it.
  build: { target: "chrome120" },
});
