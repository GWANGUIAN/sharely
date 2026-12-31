// pnpm --filter @sharely/web release
// Builds and deploys app.sharely.stream, checks that the new version works, and otherwise goes back.
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createWrangler, main, openAccount, release } from "@sharely/admin";

const folder = new URL("..", import.meta.url);
const vite = createRequire(import.meta.url).resolve("vite/package.json");

await main(async () => {
  // Never what an earlier `pnpm dev` left behind, which talks to a relay on this computer.
  execFileSync(process.execPath, [join(dirname(vite), "bin", "vite.js"), "build"], {
    cwd: fileURLToPath(folder),
    stdio: "inherit",
  });
  const account = await openAccount();
  await release({ account, wrangler: createWrangler(folder), environment: "production" });
});
