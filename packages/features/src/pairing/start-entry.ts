/** Characters of a registration key. 0/O and 1/I/L are left out because they look alike. */
const KEY_CHARACTERS = /[2-9A-HJKMNP-Z]/;
const KEY_PREFIX = "SHRL";
const KEY_LENGTH = 16;
const CODE_LENGTH = 6;
/** Its own prefix, so that the same field can take it too. */
const RECOVERY_PREFIX = "SRCV";
const RECOVERY_LENGTH = 28;

export type StartEntry =
  | { kind: "code"; code: string }
  | { kind: "key"; key: string }
  | { kind: "recovery"; code: string }
  | { kind: "empty" }
  | { kind: "code-length" }
  | { kind: "key-characters"; characters: string }
  | { kind: "key-length"; missing: number }
  | { kind: "key-too-long" };

/**
 * One field takes a connection code, a registration key or a recovery code, so nobody has to choose first.
 * Only digits means a code. Spaces, hyphens, lower case and a missing prefix are fine.
 */
export function readStartEntry(text: string): StartEntry {
  const compact = text.toUpperCase().replace(/[\s\-–—]/g, "");
  if (compact === "") return { kind: "empty" };
  if (/^\d+$/.test(compact) && compact.length < KEY_LENGTH) {
    return compact.length === CODE_LENGTH
      ? { kind: "code", code: compact }
      : { kind: "code-length" };
  }
  const recovery = compact.startsWith(RECOVERY_PREFIX);
  const prefix = recovery ? RECOVERY_PREFIX : KEY_PREFIX;
  const length = recovery ? RECOVERY_LENGTH : KEY_LENGTH;
  const body = compact.startsWith(prefix) ? compact.slice(prefix.length) : compact;
  const wrong = [...new Set(body)].filter((character) => !KEY_CHARACTERS.test(character));
  if (wrong.length > 0) return { kind: "key-characters", characters: wrong.join(", ") };
  if (body.length < length) return { kind: "key-length", missing: length - body.length };
  if (body.length > length) return { kind: "key-too-long" };
  const full = [prefix, ...(body.match(/.{4}/g) ?? [])].join("-");
  return recovery ? { kind: "recovery", code: full } : { kind: "key", key: full };
}
