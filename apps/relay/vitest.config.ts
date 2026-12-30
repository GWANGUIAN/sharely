import { generateKeyPairSync } from "node:crypto";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

const migrations = await readD1Migrations(`${import.meta.dirname}/migrations`);

// Read from here because wrangler.jsonc lists them as secrets.
process.env.REGISTRATION_KEY_PEPPER = "test-pepper";
process.env.SESSION_SIGNING_KEY = "test-session-key";
const vapid = generateKeyPairSync("ec", { namedCurve: "P-256" });
process.env.VAPID_PRIVATE_KEY = JSON.stringify(vapid.privateKey.export({ format: "jwk" }));
const google = generateKeyPairSync("rsa", { modulusLength: 2048 });
process.env.FCM_SERVICE_ACCOUNT = JSON.stringify({
  project_id: "sharely-test",
  client_email: "relay@sharely-test.example",
  private_key: google.privateKey.export({ format: "pem", type: "pkcs8" }),
});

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
