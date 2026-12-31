import { type LookupAddress, lookup } from "node:dns";
import { Resolver } from "node:dns/promises";
import type { LookupFunction } from "node:net";
import { ZONE } from "./cloudflare.ts";

export interface Dns {
  /** As every program on this computer asks. */
  system(host: string): Promise<LookupAddress[]>;
  /** The IPv4 addresses from the DNS servers of the zone itself. */
  zone(host: string): Promise<string[]>;
}

const asking = (servers: string[]) => {
  const resolver = new Resolver({ timeout: 3_000, tries: 2 });
  resolver.setServers(servers);
  return resolver;
};

/** Only says which servers the zone has. Node does not find the DNS server of every computer. */
const PUBLIC_DNS = ["1.1.1.1", "1.0.0.1"];

const realDns: Dns = {
  system: (host) =>
    new Promise((resolve, reject) => {
      lookup(host, { all: true }, (error, found) => (error ? reject(error) : resolve(found)));
    }),
  async zone(host) {
    const open = asking(PUBLIC_DNS);
    const names = await open.resolveNs(ZONE);
    const servers = await Promise.all(names.map((name) => open.resolve4(name)));
    return asking(servers.flat()).resolve4(host);
  },
};

export const isUnknownHost = (error: unknown) =>
  error instanceof Error && "code" in error && error.code === "ENOTFOUND";

/**
 * Asked for a new domain a moment too early, a DNS server remembers for up to half an hour that
 * there is none. The servers of the zone remember nothing, so they have the last word.
 */
export async function addressesOf(host: string, dns: Dns = realDns): Promise<LookupAddress[]> {
  try {
    return await dns.system(host);
  } catch (error) {
    if (!isUnknownHost(error)) throw error;
    // Where the zone cannot be asked either, the first answer says more than the second.
    const found = await dns.zone(host).catch(() => []);
    if (found.length === 0) throw error;
    return found.map((address) => ({ address, family: 4 }));
  }
}

/** For the `lookup` option of a request. */
export const freshLookup: LookupFunction = (host, options, callback) => {
  addressesOf(host).then(
    (found) => {
      const [first] = found;
      if (options.all || !first) callback(null, found);
      else callback(null, first.address, first.family);
    },
    (error: NodeJS.ErrnoException) => callback(error, ""),
  );
};
