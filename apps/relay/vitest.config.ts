import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

const migrations = await readD1Migrations(`${import.meta.dirname}/migrations`);

// Read from here because wrangler.jsonc lists them as secrets.
process.env.REGISTRATION_KEY_PEPPER = "test-pepper";
process.env.SESSION_SIGNING_KEY = "test-session-key";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        bindings: { TEST_MIGRATIONS: migrations },
      },
    }),
  ],
  test: { setupFiles: ["./test/setup.ts"] },
});
