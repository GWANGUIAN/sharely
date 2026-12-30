import { storybookTest } from "@storybook/addon-vitest/vitest-plugin";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

// Every story runs in a real browser once per theme, with an accessibility check.
export default defineConfig({
  test: {
    projects: ["dark", "light"].map((theme) => ({
      extends: "./vite.config.ts",
      plugins: [storybookTest({ configDir: ".storybook" })],
      test: {
        name: theme,
        // The flows run real devices with real encryption, on slow computers as well.
        testTimeout: 40_000,
        env: { VITE_THEME: theme },
        browser: {
          enabled: true,
          headless: true,
          provider: playwright(),
          instances: [{ browser: "chromium" }],
        },
      },
    })),
  },
});
