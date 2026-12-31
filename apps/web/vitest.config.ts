import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      { extends: true, test: { name: "node", include: ["{test,worker}/**/*.test.ts"] } },
      {
        // The storage has to work in WebKit, not in an imitation of it.
        extends: true,
        test: {
          name: "browser",
          include: ["test/**/*.browser.ts"],
          // Otherwise the profile below is ignored.
          fileParallelism: false,
          browser: {
            enabled: true,
            headless: true,
            screenshotFailures: false,
            // A profile on disk: without one, as in a private window, WebKit stores no blobs.
            provider: playwright({ persistentContext: "node_modules/.vite/webkit-profile" }),
            instances: [{ browser: "webkit" }],
          },
        },
      },
    ],
  },
});
