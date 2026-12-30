import type { ClientPorts } from "@sharely/client";
import { createWebTransport } from "@sharely/platform";

export const PRODUCTION = "https://relay.sharely.stream";

/** `AUDIENCE` in the wrangler.jsonc of the relay. */
function audienceOf({ hostname }: URL): string {
  if (hostname === "localhost" || hostname === "127.0.0.1") return "relay.test";
  return hostname.startsWith("sharely-relay-preview.") ? "sharely-relay-preview" : hostname;
}

export function relayAt(address: string): ClientPorts["relay"] {
  const url = new URL(address);
  return { transport: createWebTransport(url.origin), audience: audienceOf(url) };
}
