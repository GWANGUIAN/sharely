import {
  createFakeDatabase,
  createFakeFiles,
  createFakeSecureStore,
  systemClock,
} from "@sharely/platform";
import { FAKE_REGISTRATION_KEY, FakeRelay } from "../fake-relay/fake-relay.ts";
import { databaseContract, filesContract, relayContract, secureStoreContract } from "./index.ts";

databaseContract("fake", async () => {
  const database = createFakeDatabase();
  return { open: async () => database };
});

for (const kind of ["bytes", "key"] as const) {
  secureStoreContract(`fake with ${kind}`, async () => {
    const store = createFakeSecureStore(kind);
    return { open: async () => store };
  });
}

filesContract("fake", async () => {
  const files = createFakeFiles();
  return { open: async () => files, lose: async (ref) => files.lose(ref) };
});

const relay = new FakeRelay({ clock: systemClock });
relayContract("fake", {
  relay: () => ({ transport: relay, audience: relay.audience }),
  createRegistrationKey: async () => FAKE_REGISTRATION_KEY,
});
