// pnpm --filter @sharely/relay release <preview|production>
// Migrates the database, deploys, checks that the new version works, and otherwise goes back.
import { main, nameOf, openAccount, release } from "@sharely/admin";
import { readEnvironment, wrangler } from "./wrangler.ts";

await main(async () => {
  const environment = readEnvironment();
  const account = await openAccount();
  // Migrations run first, so each one has to work with the version that is still running. If that
  // one comes back, the database and the stored files stay as they are.
  const name = nameOf(environment);
  wrangler(account, ["d1", "migrations", "apply", name, "--remote", "--env", environment]);
  await release({ account, wrangler, environment });
});
