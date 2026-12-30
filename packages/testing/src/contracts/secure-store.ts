import {
  type DeviceKeys,
  generateDeviceKeys,
  publicKeysOf,
  sign,
  verifySignature,
} from "@sharely/crypto";
import type { SecureStorePort } from "@sharely/platform";
import { describe, expect, it } from "vitest";
import { unwrap } from "../virtual-device.ts";

/** `open` opens the same store each time within one test, as if the app had restarted. */
export function secureStoreContract(
  name: string,
  createStore: () => Promise<{ open: () => Promise<SecureStorePort> }>,
) {
  describe(`secure store contract: ${name}`, () => {
    it("keeps the keys of a device over a restart", async () => {
      const { open } = await createStore();
      const store = await open();
      expect(unwrap(await store.get("device"))).toBeNull();
      if (store.accepts === "bytes") {
        const bytes = Uint8Array.of(0, 1, 254, 255);
        unwrap(await store.set("device", { kind: "bytes", bytes }));
        expect(unwrap(await (await open()).get("device"))).toEqual({ kind: "bytes", bytes });
      } else {
        const keys = await generateDeviceKeys({ extractable: false });
        unwrap(await store.set("device", { kind: "key", key: keys }));
        const read = unwrap(await (await open()).get("device"));
        if (read?.kind !== "key") throw new Error("the key did not come back");
        const { signKey } = await publicKeysOf(keys);
        const data = Uint8Array.of(1);
        const signature = await sign(read.key as DeviceKeys, data);
        expect(await verifySignature(signKey, signature, data)).toBe(true);
      }
    });

    it("refuses the kind of value that it cannot protect", async () => {
      const store = await (await createStore()).open();
      const value =
        store.accepts === "bytes"
          ? ({ kind: "key", key: {} } as const)
          : ({ kind: "bytes", bytes: Uint8Array.of(1) } as const);
      expect(await store.set("x", value)).toEqual({ ok: false, error: "unsupported-value" });
    });

    it("forgets what is deleted", async () => {
      const { open } = await createStore();
      const store = await open();
      if (store.accepts === "bytes") {
        unwrap(await store.set("x", { kind: "bytes", bytes: Uint8Array.of(1) }));
      } else {
        const key = await generateDeviceKeys({ extractable: false });
        unwrap(await store.set("x", { kind: "key", key }));
      }
      unwrap(await store.delete("x"));
      unwrap(await store.delete("never there"));
      expect(unwrap(await (await open()).get("x"))).toBeNull();
    });
  });
}
