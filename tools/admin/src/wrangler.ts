import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { type Account, localEnvironment, WRANGLER } from "./cloudflare.ts";

export interface WranglerOptions {
  input?: string;
  env?: Record<string, string>;
  isCaptured?: boolean;
}

/**
 * Runs wrangler in a package on the account of Sharely, and on no other. Returns what it printed if
 * `isCaptured`.
 */
export type Wrangler = (
  account: Account,
  args: readonly string[],
  options?: WranglerOptions,
) => string;

/** `folder` is that of the package with the `wrangler.jsonc`. */
export const createWrangler =
  (folder: URL): Wrangler =>
  (account, args, options = {}) => {
    const isCi = Boolean(process.env.CI);
    const { status, stdout } = spawnSync(
      process.execPath,
      [WRANGLER, ...args, ...(isCi ? [] : ["--profile", "default"])],
      {
        cwd: fileURLToPath(folder),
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
  };

/** Runs a script. Prints only the message, so that a mistake is easy to read. */
export async function main(run: () => Promise<void>): Promise<void> {
  try {
    await run();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
