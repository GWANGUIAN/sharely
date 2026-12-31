// pnpm --filter @sharely/relay secrets <preview|production>
// Makes the secrets that the relay does not have yet and hands them to Cloudflare. Nobody has to see
// or type them. Those that exist stay: a new VAPID key would end the notifications of every iPhone.
import { generateKeyPairSync, randomBytes } from "node:crypto";
import {
  type Account,
  type Environment,
  ensurePepper,
  main,
  nameOf,
  openAccount,
} from "@sharely/admin";
import { readEnvironment, wrangler } from "./wrangler.ts";

function knownSecrets(account: Account, environment: Environment): string[] {
  const args = ["secret", "list", "--env", environment, "--format", "json"];
  const output = wrangler(account, args, { isCaptured: true });
  const list: { name: string }[] = JSON.parse(output.slice(output.indexOf("[")));
  return list.map(({ name }) => name);
}

function createVapidKey(): string {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  return JSON.stringify(privateKey.export({ format: "jwk" }));
}

await main(async () => {
  const environment = readEnvironment();
  const makers: Record<string, () => string> = {
    REGISTRATION_KEY_PEPPER: () => ensurePepper(environment).pepper,
    SESSION_SIGNING_KEY: () => randomBytes(32).toString("base64url"),
    VAPID_PRIVATE_KEY: createVapidKey,
  };
  const account = await openAccount();
  const known = knownSecrets(account, environment);
  const missing = Object.keys(makers).filter((name) => !known.includes(name));
  if (missing.length > 0) {
    const input = JSON.stringify(
      Object.fromEntries(missing.map((name) => [name, makers[name]?.()])),
    );
    wrangler(account, ["secret", "bulk", "--env", environment], { input });
  }
  console.log(`${nameOf(environment)}: made ${missing.join(", ") || "nothing, it has them all"}.`);
  if (missing.includes("REGISTRATION_KEY_PEPPER")) {
    console.log(
      `Keep a copy of ~/.sharely/relay-${environment}.pepper in your password manager. Without it, registration keys can no longer be made.`,
    );
  }
  if (!known.includes("FCM_SERVICE_ACCOUNT")) {
    console.log("FCM_SERVICE_ACCOUNT is still missing. It comes from Firebase: see M-09.");
  }
});
