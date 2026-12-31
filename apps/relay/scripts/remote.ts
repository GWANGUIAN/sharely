// pnpm --filter @sharely/relay remote <wrangler arguments>
// Example: remote tail --env production
import { main, openAccount } from "@sharely/admin";
import { wrangler } from "./wrangler.ts";

await main(async () => {
  wrangler(await openAccount(), process.argv.slice(2));
});
