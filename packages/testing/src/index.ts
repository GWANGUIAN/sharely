// For scripts that may not depend on `platform` themselves.
export { createWebTransport } from "@sharely/platform";
export { createFakeClock, type FakeClock } from "./fake-clock.ts";
export {
  FAKE_REGISTRATION_KEY,
  FakeRelay,
  type FakeRelayOptions,
} from "./fake-relay/fake-relay.ts";
export {
  createFaultyNetwork,
  type FaultyNetwork,
  type FaultyNetworkOptions,
} from "./faulty-network.ts";
export { createRandom } from "./random.ts";
export { RelayChannel, RelayError } from "./relay-channel.ts";
export {
  createIdentity,
  type RelayAddress,
  requestJson,
  requestText,
  unwrap,
  VirtualDevice,
} from "./virtual-device.ts";
export {
  addDevice,
  findPairing,
  type Invitation,
  invite,
  join,
  openPairing,
} from "./virtual-pairing.ts";
