import react from "@astrojs/react";
import sitemap from "@astrojs/sitemap";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://sharely.stream",
  // `/ko`, not `/ko/`: that is what people see and share.
  trailingSlash: "never",
  build: { format: "file" },
  devToolbar: { enabled: false },
  integrations: [
    react(),
    sitemap({ i18n: { defaultLocale: "ko", locales: { ko: "ko", en: "en" } } }),
  ],
  vite: { plugins: [tailwindcss()] },
});
