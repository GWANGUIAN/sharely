import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

export const ENVIRONMENTS = ["preview", "production"] as const;
export type Environment = (typeof ENVIRONMENTS)[number];

/** Name of the Worker, the database and the bucket. */
export const nameOf = (environment: Environment) =>
  environment === "production" ? "sharely-relay" : "sharely-relay-preview";

const ZONE = "sharely.stream";
const API = "https://api.cloudflare.com/client/v4";
const PACKAGE = createRequire(import.meta.url).resolve("wrangler/package.json");
export const WRANGLER = join(dirname(PACKAGE), "bin", "wrangler.js");

export interface Account {
  id: string;
  /** Never print this. */
  token: string;
}

interface Answer<Value> {
  success: boolean;
  errors: { code: number; message: string }[];
  result: Value;
}

async function call<Value>(token: string, path: string, body?: unknown): Promise<Value> {
  const init: RequestInit = { headers: { Authorization: `Bearer ${token}` } };
  if (body !== undefined) Object.assign(init, { method: "POST", body: JSON.stringify(body) });
  const response = await fetch(API + path, init);
  const answer = (await response.json()) as Answer<Value>;
  if (answer.success) return answer.result;
  // Never the request: it can hold a hash or a memo.
  const reasons = answer.errors.map(({ code, message }) => `${message} (${code})`);
  throw new Error(`Cloudflare refused: ${reasons.join(", ") || response.status}`);
}

/**
 * On this computer the account is the one that owns sharely.stream in the profile `default`: other
 * profiles belong to other people. In CI both values come from the environment.
 */
export async function openAccount(): Promise<Account> {
  const { CLOUDFLARE_API_TOKEN: ciToken, CLOUDFLARE_ACCOUNT_ID: ciAccount } = process.env;
  if (process.env.CI) {
    if (!ciToken || !ciAccount)
      throw new Error("the Cloudflare secrets of this workflow are missing");
    return { id: ciAccount, token: ciToken };
  }
  const output = execFileSync(
    process.execPath,
    [WRANGLER, "auth", "token", "--json", "--profile", "default"],
    { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], env: localEnvironment() },
  );
  const { token } = JSON.parse(output.slice(output.indexOf("{"), output.lastIndexOf("}") + 1));
  if (typeof token !== "string") throw new Error("log in first: wrangler login --profile default");
  const zones = await call<{ account: { id: string } }[]>(token, `/zones?name=${ZONE}`);
  const [zone] = zones;
  if (!zone) throw new Error(`the profile "default" does not own ${ZONE}`);
  return { id: zone.account.id, token };
}

/** Without credentials that would win over the profile. */
export function localEnvironment(): NodeJS.ProcessEnv {
  const { CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, ...rest } = process.env;
  return { ...rest, WRANGLER_HIDE_BANNER: "true" };
}

export type Query = <Row>(sql: string, ...values: (number | string | null)[]) => Promise<Row[]>;

/** Runs SQL on the database of the relay. */
export async function openDatabase(account: Account, environment: Environment): Promise<Query> {
  const base = `/accounts/${account.id}/d1/database`;
  const name = nameOf(environment);
  const databases = await call<{ uuid: string; name: string }[]>(
    account.token,
    `${base}?name=${name}`,
  );
  const database = databases.find((candidate) => candidate.name === name);
  if (!database) throw new Error(`there is no database ${name}`);
  return async <Row>(sql: string, ...params: (number | string | null)[]) => {
    const results = await call<{ results: Row[] }[]>(
      account.token,
      `${base}/${database.uuid}/query`,
      { sql, params },
    );
    return results[0]?.results ?? [];
  };
}
