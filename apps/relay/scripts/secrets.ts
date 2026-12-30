// pnpm --filter @sharely/relay secrets <preview|production>
// Makes the secrets of the relay and hands them to Cloudflare. Nobody has to see or type them.
import { randomBytes } from "node:crypto";
import { ensurePepper, nameOf, openAccount } from "@sharely/admin";
import { main, readEnvironment, wrangler } from "./wrangler.ts";

await main(async () => {
  const environment = readEnvironment();
  const account = await openAccount();
  const { pepper, isNew } = ensurePepper(environment);
  // A new one every time. Devices then just log in again.
  const signingKey = randomBytes(32).toString("base64url");
  const input = JSON.stringify({
    REGISTRATION_KEY_PEPPER: pepper,
    SESSION_SIGNING_KEY: signingKey,
  });
  wrangler(account, ["secret", "bulk", "--env", environment], { input });
  console.log(
    `${nameOf(environment)} has its secrets. ${isNew ? "Made" : "Used"} ~/.sharely/relay-${environment}.pepper: keep a copy in your password manager. Without it, registration keys can no longer be made.`,
  );
});
