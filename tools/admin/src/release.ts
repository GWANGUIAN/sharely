import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { get } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import type { Account, Environment } from "./cloudflare.ts";
import { freshLookup, isUnknownHost } from "./lookup.ts";
import type { Wrangler } from "./wrangler.ts";

export interface Release {
  account: Account;
  wrangler: Wrangler;
  environment: Environment;
}

const HEALTH_MS = 120_000;
const RETRY_MS = 2_000;

interface Deployment {
  versionId: string;
  address: string;
}

function deploy({ account, wrangler, environment }: Release): Deployment {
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

/** Not `fetch`, which cannot be told where to look up the domain. */
async function read(url: string): Promise<string> {
  const request = get(url, { lookup: freshLookup, signal: AbortSignal.timeout(10_000) });
  const [response] = (await once(request, "response")) as [IncomingMessage];
  return text(response);
}

async function healthOf({ versionId, address }: Deployment): Promise<Health> {
  try {
    const { ok, version } = JSON.parse(await read(`${address}/healthz`));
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

/**
 * Deploys a Worker, checks at `/healthz` that the new version works, and otherwise goes back to the
 * one before.
 */
export async function release(options: Release): Promise<Deployment> {
  const { account, wrangler, environment } = options;
  const deployment = deploy(options);
  const health = await waitForHealth(deployment);
  if (health === "healthy") {
    console.log(`${deployment.address} runs version ${deployment.versionId}`);
    return deployment;
  }
  if (health === "unknown") {
    // Says nothing about the version, so it stays.
    throw new Error(
      `deployed, but not checked: nobody knows the address ${deployment.address} yet`,
    );
  }
  const message = "health check failed";
  wrangler(account, ["rollback", "--env", environment, "--yes", "--message", message]);
  throw new Error(`version ${deployment.versionId} was not healthy, so it was rolled back`);
}
