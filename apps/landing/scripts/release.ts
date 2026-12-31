// pnpm --filter @sharely/landing release
// Builds and deploys sharely.stream, checks that the new version works, and otherwise goes back.
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createWrangler, main, openAccount, release } from "@sharely/admin";

const folder = new URL("..", import.meta.url);
const require = createRequire(import.meta.url);
const astro = require.resolve("astro/package.json");
const bin: unknown = require(astro).bin.astro;

await main(async () => {
  execFileSync(process.execPath, [join(dirname(astro), String(bin)), "build"], {
    cwd: fileURLToPath(folder),
    stdio: "inherit",
  });
  const account = await openAccount();
  await release({ account, wrangler: createWrangler(folder), environment: "production" });
});
