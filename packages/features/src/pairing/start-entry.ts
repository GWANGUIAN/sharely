import { CODE_ALPHABET, formatCode, RECOVERY_CODE, REGISTRATION_KEY } from "@sharely/core";

const CODE_LENGTH = 6;

export type StartEntry =
  | { kind: "code"; code: string }
  | { kind: "key"; key: string }
  | { kind: "recovery"; code: string }
  | { kind: "empty" }
  | { kind: "code-length" }
  | { kind: "key-characters"; characters: string }
  | { kind: "key-length"; missing: number }
  | { kind: "key-too-long" }
  | { kind: "recovery-characters"; characters: string }
  | { kind: "recovery-length"; missing: number }
  | { kind: "recovery-too-long" };

/**
 * One field takes a connection code, a registration key or a recovery code, so nobody has to choose first. Only
 * digits means a code. Spaces, hyphens and lower case are fine, and a key needs no prefix.
 */
export function readStartEntry(text: string): StartEntry {
  const { prefix, length } = REGISTRATION_KEY;
  const compact = text.toUpperCase().replace(/[\s\-–—]/g, "");
  if (compact === "") return { kind: "empty" };
  if (/^\d+$/.test(compact) && compact.length < length) {
    return compact.length === CODE_LENGTH
      ? { kind: "code", code: compact }
      : { kind: "code-length" };
  }
  if (compact.startsWith(RECOVERY_CODE.prefix)) {
    return readRecoveryCode(compact.slice(RECOVERY_CODE.prefix.length));
  }
  const body = compact.startsWith(prefix) ? compact.slice(prefix.length) : compact;
  const characters = wrongCharacters(body);
  if (characters) return { kind: "key-characters", characters };
  if (body.length < length) return { kind: "key-length", missing: length - body.length };
  if (body.length > length) return { kind: "key-too-long" };
  return { kind: "key", key: formatCode(REGISTRATION_KEY, body) };
}

function readRecoveryCode(body: string): StartEntry {
  const characters = wrongCharacters(body);
  if (characters) return { kind: "recovery-characters", characters };
  const missing = RECOVERY_CODE.length - body.length;
  if (missing > 0) return { kind: "recovery-length", missing };
  if (missing < 0) return { kind: "recovery-too-long" };
  return { kind: "recovery", code: formatCode(RECOVERY_CODE, body) };
}

const wrongCharacters = (body: string) =>
  [...new Set(body)].filter((character) => !CODE_ALPHABET.includes(character)).join(", ");
