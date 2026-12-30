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

/** The version that answers at the moment, or null when nothing healthy does. */
async function healthyVersion(address: string): Promise<string | null> {
  try {
    const response = await fetch(`${address}/healthz`, { signal: AbortSignal.timeout(10_000) });
    const { ok, version } = JSON.parse(await response.text());
    return ok ? version : null;
  } catch {
    return null; // Not reachable yet: a new domain needs a moment for its certificate.
  }
}

async function isHealthy({ versionId, address }: Deployment): Promise<boolean> {
  for (const end = Date.now() + HEALTH_MS; Date.now() < end; ) {
    if ((await healthyVersion(address)) === versionId) return true;
    await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
  }
  return false;
}

await main(async () => {
  const environment = readEnvironment();
  const account = await openAccount();
  // Migrations run first, so each one has to work with the version that is still running.
  const name = nameOf(environment);
  wrangler(account, ["d1", "migrations", "apply", name, "--remote", "--env", environment]);
  const deployment = deploy(account, environment);
  if (await isHealthy(deployment)) {
    console.log(`${deployment.address} runs version ${deployment.versionId}`);
    return;
  }
  // Goes back to the version before. The database and the stored files stay as they are.
  const message = "health check failed";
  wrangler(account, ["rollback", "--env", environment, "--yes", "--message", message]);
  throw new Error(`version ${deployment.versionId} was not healthy, so it was rolled back`);
});
