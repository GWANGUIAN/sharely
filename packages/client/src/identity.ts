import { err, ok, type Result } from "@sharely/core";
import {
  type DeviceKeys,
  exportDeviceKeys,
  generateDeviceKeys,
  importDeviceKeys,
} from "@sharely/crypto";
import type { SecureStoreError, SecureStorePort, SecureValue } from "@sharely/platform";
import * as z from "zod/mini";
import { read, write } from "./records.ts";

const NAME = "device-keys";

const exportedKeys = z.object({
  signKey: z.string(),
  agreeKey: z.string(),
  signPrivate: z.string(),
  agreePrivate: z.string(),
});

const isPair = (value: unknown): value is CryptoKeyPair =>
  z
    .object({ privateKey: z.instanceof(CryptoKey), publicKey: z.instanceof(CryptoKey) })
    .safeParse(value).success;

/** Makes the keys of a new device. A store that holds live keys gets keys nobody can read out. */
export const createKeys = ({ accepts }: SecureStorePort): Promise<DeviceKeys> =>
  generateDeviceKeys({ extractable: accepts === "bytes" });

export async function saveKeys(
  store: SecureStorePort,
  keys: DeviceKeys,
): Promise<Result<void, SecureStoreError>> {
  const value: SecureValue =
    store.accepts === "key"
      ? { kind: "key", key: { sign: keys.sign, agree: keys.agree } }
      : { kind: "bytes", bytes: write(await exportDeviceKeys(keys)) };
  return store.set(NAME, value);
}

export async function loadKeys(
  store: SecureStorePort,
): Promise<Result<DeviceKeys, SecureStoreError | "missing" | "damaged">> {
  const stored = await store.get(NAME);
  if (!stored.ok) return stored;
  if (stored.value === null) return err("missing");
  if (stored.value.kind === "key") {
    const { key } = stored.value;
    if (!("sign" in key && "agree" in key)) return err("damaged");
    const { sign, agree } = key;
    return isPair(sign) && isPair(agree) ? ok({ sign, agree }) : err("damaged");
  }
  const exported = read(exportedKeys, stored.value.bytes);
  if (!exported.ok) return exported;
  const keys = await importDeviceKeys(exported.value, { extractable: false });
  return keys.ok ? keys : err("damaged");
}

export const deleteKeys = (store: SecureStorePort) => store.delete(NAME);
