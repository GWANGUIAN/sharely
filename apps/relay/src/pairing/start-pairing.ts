import { PAIRING_MS } from "@sharely/core";
import type { PairingResponse } from "@sharely/protocol";
import { fail, type Outcome } from "../outcome.ts";
import { claimCode, findCode } from "../repositories/pairing-codes.ts";
import { hmac } from "../security/hash.ts";

const ATTEMPTS = 5;

/** Six digits are easy to guess from a plain hash, so the hash needs the secret. */
const hashCode = (env: Env, code: string) =>
  hmac(env.REGISTRATION_KEY_PEPPER, `pairing-code ${code}`);

/** Every code equally likely: values that would favour the low ones are thrown away. */
function randomCode(): string {
  const fair = 2 ** 32 - (2 ** 32 % 1_000_000);
  for (;;) {
    const [value = fair] = crypto.getRandomValues(new Uint32Array(1));
    if (value < fair) return String(value % 1_000_000).padStart(6, "0");
  }
}

export async function startPairing(env: Env, now: number): Promise<Outcome<PairingResponse>> {
  const expiresAt = now + PAIRING_MS;
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const pairingId = crypto.randomUUID();
    const code = randomCode();
    const codeHash = await hashCode(env, code);
    if (!(await claimCode(env.DB, { codeHash, pairingId, expiresAt }, now))) continue;
    const ticket = await env.PAIRINGS.getByName(pairingId).create(pairingId, codeHash, expiresAt);
    return { ok: true, value: { pairingId, code, ticket, expiresAt } };
  }
  return fail("UNAVAILABLE");
}

export async function findPairing(env: Env, code: string, now: number): Promise<Outcome<string>> {
  const pairingId = await findCode(env.DB, await hashCode(env, code), now);
  if (pairingId === null) return fail("PAIRING_NOT_FOUND");
  const found = await env.PAIRINGS.getByName(pairingId).find();
  return found.ok ? { ok: true, value: pairingId } : found;
}
