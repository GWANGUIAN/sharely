/** Characters of a registration key. 0/O and 1/I/L are left out because they look alike. */
const KEY_CHARACTERS = /[2-9A-HJKMNP-Z]/;
const KEY_PREFIX = "SHRL";
const KEY_LENGTH = 16;
const CODE_LENGTH = 6;

export type StartEntry =
  | { kind: "code"; code: string }
  | { kind: "key"; key: string }
  | { kind: "empty" }
  | { kind: "code-length" }
  | { kind: "key-characters"; characters: string }
  | { kind: "key-length"; missing: number }
  | { kind: "key-too-long" };

/**
 * One field takes both a connection code and a registration key, so nobody has to choose first.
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
  const body = compact.startsWith(KEY_PREFIX) ? compact.slice(KEY_PREFIX.length) : compact;
  const wrong = [...new Set(body)].filter((character) => !KEY_CHARACTERS.test(character));
  if (wrong.length > 0) return { kind: "key-characters", characters: wrong.join(", ") };
  if (body.length < KEY_LENGTH) return { kind: "key-length", missing: KEY_LENGTH - body.length };
  if (body.length > KEY_LENGTH) return { kind: "key-too-long" };
  return { kind: "key", key: [KEY_PREFIX, ...(body.match(/.{4}/g) ?? [])].join("-") };
}
