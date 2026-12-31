import { createWrangler, ENVIRONMENTS, type Environment } from "@sharely/admin";

export const wrangler = createWrangler(new URL("..", import.meta.url));

export function readEnvironment(): Environment {
  const environment = ENVIRONMENTS.find((name) => name === process.argv[2]);
  if (!environment) throw new Error("say which one: preview or production");
  return environment;
}
