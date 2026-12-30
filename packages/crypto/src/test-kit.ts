import type { Device, Result } from "@sharely/core";
import type { Bytes } from "@sharely/protocol";
import { type DeviceKeys, generateDeviceKeys, publicKeysOf } from "./device-keys.ts";

// Shared by the tests of this package only.

export const uuid = (end: number) => `0198c0de-0000-7000-8000-${String(end).padStart(12, "0")}`;

export async function createDevice(end: number): Promise<{ device: Device; keys: DeviceKeys }> {
  const keys = await generateDeviceKeys({ extractable: true });
  const publicKeys = await publicKeysOf(keys);
  return {
    keys,
    device: { deviceId: uuid(end), name: `device ${end}`, kind: "windows", ...publicKeys },
  };
}

export function unwrap<T, E>(result: Result<T, E>): T {
  if (!result.ok) throw new Error(`unexpected failure: ${String(result.error)}`);
  return result.value;
}

export const errorOf = (result: Result<unknown, unknown>) => (result.ok ? null : result.error);

function flipBit(bytes: Bytes, bit: number): Bytes {
  const copy = bytes.slice();
  copy[bit >> 3] = (copy[bit >> 3] ?? 0) ^ (1 << (bit & 7));
  return copy;
}

/** Runs `open` on copies of `bytes` with one bit changed, for every bit, and returns the errors. */
export async function errorsOfEveryBit(
  bytes: Bytes,
  open: (changed: Bytes) => Promise<Result<unknown, unknown>>,
): Promise<Set<unknown>> {
  const errors = new Set<unknown>();
  // Together rather than one by one: a round trip to WebKit's crypto thread takes milliseconds.
  for (let start = 0; start < bytes.length * 8; start += 128) {
    const bits = Array.from({ length: 128 }, (_, index) => start + index);
    const inside = bits.filter((bit) => bit < bytes.length * 8);
    for (const result of await Promise.all(inside.map((bit) => open(flipBit(bytes, bit))))) {
      errors.add(errorOf(result));
    }
  }
  return errors;
}
