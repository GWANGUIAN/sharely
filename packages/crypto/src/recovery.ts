import {
  CODE_ALPHABET,
  err,
  formatCode,
  ok,
  parseCode,
  RECOVERY_CODE,
  type RecoveryKeys,
  type Result,
} from "@sharely/core";
import {
  type Bytes,
  canonicalBytes,
  decodeRecovery,
  encodeSecret,
  fromBase64Url,
  toBase64Url,
  toUtf8,
} from "@sharely/protocol";
import {
  type DeviceKeys,
  exportDeviceKeys,
  generateDeviceKeys,
  importDeviceKeys,
  publicKeysOf,
} from "./device-keys.ts";
import { decrypt, deriveBytes, encrypt, type RandomBytes, randomBytes } from "./primitives.ts";
import { type VerifiedRoster, verifyOwnSignature } from "./roster.ts";

/** Picks letters without favouring any: bytes that would are thrown away. */
export function createRecoveryCode(random: RandomBytes = randomBytes): string {
  const fair = 256 - (256 % CODE_ALPHABET.length);
  let body = "";
  while (body.length < RECOVERY_CODE.length) {
    for (const byte of random(RECOVERY_CODE.length)) {
      if (byte < fair && body.length < RECOVERY_CODE.length) {
        body += CODE_ALPHABET.charAt(byte % CODE_ALPHABET.length);
      }
    }
  }
  return formatCode(RECOVERY_CODE, body);
}

interface RecoverySecrets {
  /** Finds the bundle on the server, which stores only a hash of it. */
  lookup: string;
  wrapKey: Bytes;
}

export async function recoverySecrets(
  code: string,
): Promise<Result<RecoverySecrets, "invalid-code">> {
  const body = parseCode(RECOVERY_CODE, code);
  if (body === null) return err("invalid-code");
  const secret = toUtf8(body);
  const [lookup, wrapKey] = await Promise.all([
    deriveBytes(secret, canonicalBytes("recovery-lookup")),
    deriveBytes(secret, canonicalBytes("recovery-wrap")),
  ]);
  return ok({ lookup: toBase64Url(lookup), wrapKey });
}

export interface NewRecoveryKeys {
  keys: DeviceKeys;
  /** Goes into the roster before the bundle is made. */
  publicKeys: RecoveryKeys;
}

export async function createRecoveryKeys(): Promise<NewRecoveryKeys> {
  const keys = await generateDeviceKeys({ extractable: true });
  return { keys, publicKeys: await publicKeysOf(keys) };
}

const bundleInfo = canonicalBytes("recovery-bundle");

/** `anchor` is the roster that names these recovery keys. Recovery verifies all later ones from it. */
export async function sealRecovery(
  code: string,
  keys: DeviceKeys,
  anchor: VerifiedRoster,
  random: RandomBytes = randomBytes,
): Promise<Result<{ lookup: string; bundle: string }, "invalid-code">> {
  const secrets = await recoverySecrets(code);
  if (!secrets.ok) return secrets;
  const { signPrivate, agreePrivate } = await exportDeviceKeys(keys);
  const plaintext = encodeSecret({ signPrivate, agreePrivate, roster: anchor.signed });
  const bundle = await encrypt(secrets.value.wrapKey, plaintext, bundleInfo, random);
  return ok({ lookup: secrets.value.lookup, bundle: toBase64Url(bundle) });
}

export async function openRecovery(
  code: string,
  bundle: string,
): Promise<
  Result<{ keys: DeviceKeys; anchor: VerifiedRoster }, "invalid-code" | "invalid-bundle">
> {
  const secrets = await recoverySecrets(code);
  if (!secrets.ok) return secrets;
  const bytes = fromBase64Url(bundle);
  if (bytes === null) return err("invalid-bundle");
  const plaintext = await decrypt(secrets.value.wrapKey, bytes, bundleInfo);
  if (!plaintext.ok) return err("invalid-bundle");
  const content = decodeRecovery(plaintext.value);
  if (!content.ok) return err("invalid-bundle");
  const { roster, signPrivate, agreePrivate } = content.value;
  const anchor = await verifyOwnSignature(roster);
  if (!anchor.ok || anchor.value.roster.recovery === null) return err("invalid-bundle");
  const keys = await importDeviceKeys(
    { signPrivate, agreePrivate, ...anchor.value.roster.recovery },
    { extractable: false },
  );
  return keys.ok ? ok({ keys: keys.value, anchor: anchor.value }) : err("invalid-bundle");
}
