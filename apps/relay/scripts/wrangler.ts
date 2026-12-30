import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  type Account,
  ENVIRONMENTS,
  type Environment,
  localEnvironment,
  WRANGLER,
} from "@sharely/admin";

/**
 * Runs wrangler in this package on the account of Sharely, and on no other. Returns what it printed
 * if `isCaptured`.
 */
export function wrangler(
  account: Account,
  args: readonly string[],
  options: { input?: string; env?: Record<string, string>; isCaptured?: boolean } = {},
): string {
  const isCi = Boolean(process.env.CI);
  const { status, stdout } = spawnSync(
    process.execPath,
    [WRANGLER, ...args, ...(isCi ? [] : ["--profile", "default"])],
    {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      env: {
        ...(isCi ? process.env : localEnvironment()),
        ...options.env,
        CLOUDFLARE_ACCOUNT_ID: account.id,
      },
      encoding: "utf8",
      stdio: [
        options.input === undefined ? "inherit" : "pipe",
        options.isCaptured ? "pipe" : "inherit",
        "inherit",
      ],
      ...(options.input === undefined ? {} : { input: options.input }),
    },
  );
  if (status !== 0) throw new Error(`wrangler ${args[0]} failed`);
  return stdout ?? "";
}

export function readEnvironment(): Environment {
  const environment = ENVIRONMENTS.find((name) => name === process.argv[2]);
  if (!environment) throw new Error("say which one: preview or production");
  return environment;
}

/** Prints only the message, so that a mistake is easy to read. */
export async function main(run: () => Promise<void>): Promise<void> {
  try {
    await run();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
