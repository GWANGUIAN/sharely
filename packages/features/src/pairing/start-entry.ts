import { CODE_ALPHABET, formatCode, RECOVERY_CODE, REGISTRATION_KEY } from "@sharely/core";

const CODE_LENGTH = 6;

export type StartEntry =
  | { kind: "code"; code: string }
  | { kind: "key"; key: string }
  /** Whatever its length: there is nowhere to use it yet. */
  | { kind: "recovery" }
  | { kind: "empty" }
  | { kind: "code-length" }
  | { kind: "key-characters"; characters: string }
  | { kind: "key-length"; missing: number }
  | { kind: "key-too-long" };

/**
 * One field takes a connection code or a registration key, so nobody has to choose first. Only
 * digits means a code. Spaces, hyphens, lower case and a missing prefix are fine.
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
  if (compact.startsWith(RECOVERY_CODE.prefix)) return { kind: "recovery" };
  const body = compact.startsWith(prefix) ? compact.slice(prefix.length) : compact;
  const wrong = [...new Set(body)].filter((character) => !CODE_ALPHABET.includes(character));
  if (wrong.length > 0) return { kind: "key-characters", characters: wrong.join(", ") };
  if (body.length < length) return { kind: "key-length", missing: length - body.length };
  if (body.length > length) return { kind: "key-too-long" };
  return { kind: "key", key: formatCode(REGISTRATION_KEY, body) };
}
