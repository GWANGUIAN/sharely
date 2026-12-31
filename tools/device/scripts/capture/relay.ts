import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { createKey, WRANGLER } from "@sharely/admin";

const RELAY = fileURLToPath(new URL("../../../../apps/relay/", import.meta.url));
const START_MS = 60_000;
/** The page of the Windows app while it is developed, and that of the Android app. */
const ORIGINS = "http://localhost:*,https://localhost";

export interface LocalRelay {
  address: string;
  registrationKey: string;
  stop(): void;
}

/** Ends a program together with everything that it started. */
export function endTree(child: ChildProcess) {
  if (child.pid === undefined || child.exitCode !== null) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" });
  } else {
    child.kill();
  }
}

const quote = (value: string | number | null) =>
  typeof value === "string" ? `'${value.replaceAll("'", "''")}'` : String(value);

/** The real relay on this computer only, with everything it keeps in `folder`. */
export async function startRelay(folder: string, port: number): Promise<LocalRelay> {
  const pepper = randomBytes(32).toString("base64url");
  const secrets = join(folder, "relay.env");
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const google = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
  const service = {
    project_id: "sharely-capture",
    client_email: "relay@sharely-capture.example",
    private_key: google.export({ format: "pem", type: "pkcs8" }),
  };
  const lines = {
    REGISTRATION_KEY_PEPPER: pepper,
    SESSION_SIGNING_KEY: randomBytes(32).toString("base64url"),
    VAPID_PRIVATE_KEY: JSON.stringify(privateKey.export({ format: "jwk" })),
    FCM_SERVICE_ACCOUNT: JSON.stringify(service),
  };
  writeFileSync(
    secrets,
    Object.entries(lines)
      .map(([name, value]) => `${name}='${value}'`)
      .join("\n"),
  );
  const state = join(folder, "relay");
  const local = ["--local", "--persist-to", state];
  const wrangler = (args: string[]) => {
    const { status, stderr } = spawnSync(process.execPath, [WRANGLER, ...args], {
      cwd: RELAY,
      encoding: "utf8",
      env: { ...process.env, CI: "true", WRANGLER_HIDE_BANNER: "true" },
    });
    if (status !== 0) throw new Error(`wrangler ${args.join(" ")} failed: ${stderr}`);
  };
  wrangler(["d1", "migrations", "apply", "DB", ...local]);
  const insert = join(folder, "key.sql");
  const { key } = await createKey(
    async (sql, ...values) => {
      let index = 0;
      writeFileSync(
        insert,
        sql.replace(/\?/g, () => quote(values[index++] ?? null)),
      );
      return [];
    },
    pepper,
    { memo: "capture", uses: 1, days: 1 },
  );
  wrangler(["d1", "execute", "DB", ...local, "--file", insert]);

  const args = ["dev", "--port", String(port), "--persist-to", state, "--env-file", secrets];
  args.push("--var", `ORIGINS:${ORIGINS}`);
  const child = spawn(process.execPath, [WRANGLER, ...args], {
    cwd: RELAY,
    env: { ...process.env, CI: "true", WRANGLER_HIDE_BANNER: "true" },
    stdio: ["ignore", "ignore", "inherit"],
  });
  const address = `http://localhost:${port}`;
  for (const end = Date.now() + START_MS; ; ) {
    const isHealthy = await fetch(`${address}/healthz`).then(
      ({ ok }) => ok,
      () => false, // Not listening yet.
    );
    if (isHealthy) break;
    if (Date.now() > end || child.exitCode !== null) {
      endTree(child);
      throw new Error("the local relay did not start");
    }
    await sleep(250);
  }
  return { address, registrationKey: key, stop: () => endTree(child) };
}
