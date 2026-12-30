import { relayContract } from "@sharely/testing/contracts";
import { createRegistrationKey, createRelay } from "./kit.ts";

// The fake relay passes the same tests in `packages/testing`. The client is tested against that one.
relayContract("real", {
  relay: createRelay,
  createRegistrationKey: () => createRegistrationKey(),
});
