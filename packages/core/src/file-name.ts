const MAX_LENGTH = 200;
// biome-ignore lint/suspicious/noControlCharactersInRegex: file systems refuse them.
const FORBIDDEN = /[\\/:*?"<>|\u0000-\u001f\u007f]/g;
/** Characters that change the order of the text, so that `gnp.exe` can look like `exe.png`. */
const INVISIBLE = /[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;

/** A name from another device, made safe to create on every system. Never part of a path. */
export function safeFileName(name: string): string {
  // macOS takes Korean letters apart, and other systems would show them that way.
  const clean = name
    .normalize("NFC")
    .replace(INVISIBLE, "")
    .replace(FORBIDDEN, "_")
    .replace(/^[. ]+|[. ]+$/g, "");
  if (clean === "") return "file";
  const safe = RESERVED.test(clean) ? `_${clean}` : clean;
  if (safe.length <= MAX_LENGTH) return safe;
  // Keeps the extension, because it decides which app opens the file.
  const dot = safe.lastIndexOf(".");
  const extension = dot > 0 && safe.length - dot <= 20 ? safe.slice(dot) : "";
  return safe.slice(0, MAX_LENGTH - extension.length) + extension;
}
