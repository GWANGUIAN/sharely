import type { ClientPorts } from "@sharely/client";
import { createWebTransport } from "@sharely/platform";

/** `pnpm dev` works with the relay of `pnpm --filter @sharely/relay dev`. */
const { address, audience } =
  import.meta.env.MODE === "development"
    ? { address: "http://localhost:8787", audience: "relay.test" }
    : { address: "https://relay.sharely.stream", audience: "relay.sharely.stream" };

export const relay: ClientPorts["relay"] = { transport: createWebTransport(address), audience };
