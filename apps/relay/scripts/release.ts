// pnpm --filter @sharely/relay release <preview|production>
// Migrates the database, deploys, checks that the new version works, and otherwise goes back.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Account, type Environment, nameOf, openAccount } from "@sharely/admin";
import { main, readEnvironment, wrangler } from "./wrangler.ts";

const HEALTH_MS = 120_000;
const RETRY_MS = 2_000;

interface Deployment {
  versionId: string;
  address: string;
}

function deploy(account: Account, environment: Environment): Deployment {
  const folder = mkdtempSync(join(tmpdir(), "sharely-release-"));
  const report = join(folder, "output.ndjson");
  try {
    const args = ["deploy", "--env", environment];
    wrangler(account, args, { env: { WRANGLER_OUTPUT_FILE_PATH: report } });
    const entries = readFileSync(report, "utf8").trim().split("\n");
    const deployed = entries.map((line) => JSON.parse(line)).find(({ type }) => type === "deploy");
    const [target] = deployed?.targets ?? [];
    if (!deployed?.version_id || !target) throw new Error("wrangler did not say what it deployed");
    const address = String(target).replace(/^(https:\/\/)?([^ /]+).*$/, "https://$2");
    return { versionId: deployed.version_id, address };
  } finally {
    rmSync(folder, { recursive: true });
  }
}

type Health = "healthy" | "unhealthy" | "unknown";

/** A new domain stays unknown to a DNS server that was asked for it before it existed. */
const isUnknownHost = (error: unknown) =>
  error instanceof Error &&
  error.cause instanceof Error &&
  "code" in error.cause &&
  error.cause.code === "ENOTFOUND";

async function healthOf({ versionId, address }: Deployment): Promise<Health> {
  try {
    const response = await fetch(`${address}/healthz`, { signal: AbortSignal.timeout(10_000) });
    const { ok, version } = JSON.parse(await response.text());
    return ok && version === versionId ? "healthy" : "unhealthy";
  } catch (error) {
    // Anything else may pass too: a new domain needs a moment for its certificate.
    return isUnknownHost(error) ? "unknown" : "unhealthy";
  }
}

/** The last answer, once it is good or the time is up. */
async function waitForHealth(deployment: Deployment): Promise<Health> {
  for (const end = Date.now() + HEALTH_MS; ; ) {
    const health = await healthOf(deployment);
    if (health === "healthy" || Date.now() >= end) return health;
    await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
  }
}

await main(async () => {
  const environment = readEnvironment();
  const account = await openAccount();
  // Migrations run first, so each one has to work with the version that is still running.
  const name = nameOf(environment);
  wrangler(account, ["d1", "migrations", "apply", name, "--remote", "--env", environment]);
  const deployment = deploy(account, environment);
  const health = await waitForHealth(deployment);
  if (health === "healthy") {
    console.log(`${deployment.address} runs version ${deployment.versionId}`);
    return;
  }
  if (health === "unknown") {
    // Says nothing about the version, so it stays.
    throw new Error(`deployed, but not checked: this computer cannot find ${deployment.address}`);
  }
  // Goes back to the version before. The database and the stored files stay as they are.
  const message = "health check failed";
  wrangler(account, ["rollback", "--env", environment, "--yes", "--message", message]);
  throw new Error(`version ${deployment.versionId} was not healthy, so it was rolled back`);
});
