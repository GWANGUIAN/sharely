import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

// The same tests in every engine that will run this code: Node, Chromium (Windows, Android) and
// WebKit (macOS, iPhone).
export default defineConfig({
  test: {
    projects: [
      { extends: true, test: { name: "node" } },
      {
        extends: true,
        test: {
          name: "browser",
          browser: {
            enabled: true,
            headless: true,
            screenshotFailures: false,
            provider: playwright(),
            instances: [{ browser: "chromium" }, { browser: "webkit" }],
          },
        },
      },
    ],
  },
});
