/** 0/O and 1/I/L are left out because they look alike. */
export const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

export const REGISTRATION_KEY = { prefix: "SHRL", length: 16 } as const;
export const RECOVERY_CODE = { prefix: "SRCV", length: 28 } as const;

export type CodeFormat = typeof REGISTRATION_KEY | typeof RECOVERY_CODE;

/** `ABCDEFGH…` → `SRCV-ABCD-EFGH-…` */
export function formatCode(format: CodeFormat, body: string): string {
  return [format.prefix, ...(body.match(/.{1,4}/g) ?? [])].join("-");
}

/** Returns the characters after the prefix, or null when the text is not such a code. */
export function parseCode(format: CodeFormat, text: string): string | null {
  const compact = text.toUpperCase().replace(/[\s\-–—]/g, "");
  if (!compact.startsWith(format.prefix)) return null;
  const body = compact.slice(format.prefix.length);
  const valid =
    body.length === format.length && [...body].every((letter) => CODE_ALPHABET.includes(letter));
  return valid ? body : null;
}
