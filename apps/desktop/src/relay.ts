import type { ClientPorts } from "@sharely/client";
import { createWebTransport } from "@sharely/platform";

const PRODUCTION = "https://relay.sharely.stream";

/**
 * The one place that decides about the server. For another one, set `VITE_RELAY` while building, and
 * `VITE_RELAY_AUDIENCE` to the `AUDIENCE` of that server. The CSP in `tauri.conf.json` must allow it.
 */
export function chosenRelay(): ClientPorts["relay"] {
  const address: string = import.meta.env.VITE_RELAY || PRODUCTION;
  const audience: string = import.meta.env.VITE_RELAY_AUDIENCE || new URL(address).hostname;
  return { transport: createWebTransport(new URL(address).origin), audience };
}
