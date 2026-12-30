import type { ClientPorts } from "@sharely/client";
import { createWebTransport } from "@sharely/platform";

const PRODUCTION = "https://relay.sharely.stream";

/** `VITE_RELAY` and `VITE_RELAY_AUDIENCE` change it for the native part too, see `app/build.gradle`. */
export function chosenRelay(): ClientPorts["relay"] {
  const address: string = import.meta.env.VITE_RELAY || PRODUCTION;
  const audience: string = import.meta.env.VITE_RELAY_AUDIENCE || new URL(address).hostname;
  return { transport: createWebTransport(new URL(address).origin), audience };
}
