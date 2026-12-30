import { parseArgs } from "node:util";
import { ENVIRONMENTS, type Environment, openAccount, openDatabase } from "./cloudflare.ts";
import { readPepper } from "./pepper.ts";
import { createKey, listKeys, readUsage, revokeKey, statusOf } from "./registration-keys.ts";

const HELP = `pnpm admin key create --memo "who it is for" [--uses 1] [--days 30]
pnpm admin key list
pnpm admin key revoke <id>
pnpm admin usage

--env preview works on the preview relay instead of the real one.`;

const LIMIT_BYTES = 8 * 1024 ** 3;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    env: { type: "string", default: "production" },
    memo: { type: "string" },
    uses: { type: "string", default: "1" },
    days: { type: "string" },
  },
});

const isEnvironment = (name: string): name is Environment =>
  (ENVIRONMENTS as readonly string[]).includes(name);

const day = (time: number | null) =>
  time === null ? "" : new Date(time).toISOString().slice(0, 10);

async function run(environment: Environment, [group, action, id]: string[]): Promise<void> {
  const open = async () => openDatabase(await openAccount(), environment);
  const command = [group, action].filter(Boolean).join(" ");
  switch (command) {
    case "key create": {
      if (!values.memo) throw new Error("--memo is missing: write down who the key is for");
      const pepper = readPepper(environment);
      if (!pepper)
        throw new Error(`run first: pnpm --filter @sharely/relay secrets ${environment}`);
      const days = values.days === undefined ? null : Number(values.days);
      const wanted = { memo: values.memo, uses: Number(values.uses), days };
      const created = await createKey(await open(), pepper, wanted);
      console.log(`${created.key}\n\nID ${created.id}. The key is not shown again.`);
      return;
    }
    case "key list": {
      const keys = await listKeys(await open());
      console.table(
        keys.map((key) => ({
          id: key.id,
          memo: key.memo,
          status: statusOf(key),
          used: `${key.used}/${key.max_uses}`,
          created: day(key.created_at),
          expires: day(key.expires_at),
        })),
      );
      return;
    }
    case "key revoke": {
      if (!id) throw new Error("the ID is missing: see `pnpm admin key list`");
      if (!(await revokeKey(await open(), id))) throw new Error(`there is no key ${id}`);
      console.log(`Revoked ${id}. Spaces that already use it go on working.`);
      return;
    }
    case "usage": {
      const { spaces, bytes } = await readUsage(await open());
      const percent = Math.round((bytes / LIMIT_BYTES) * 100);
      console.log(
        `${spaces} spaces, ${(bytes / 1024 ** 2).toFixed(1)} MiB of files (${percent}% of 8 GiB)`,
      );
      return;
    }
    default:
      console.log(HELP);
      if (command) process.exitCode = 1;
  }
}

try {
  if (!isEnvironment(values.env)) throw new Error("--env must be preview or production");
  await run(values.env, positionals);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
