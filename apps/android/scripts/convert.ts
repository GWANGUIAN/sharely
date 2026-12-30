import { inflateSync } from "node:zlib";

/** A text of `@sharely/i18n` for `strings.xml`. `{device}` becomes the place that it has in `names`. */
export function toAndroidText(text: string, names: readonly string[]): string {
  const escaped = text
    .replaceAll("\\", "\\\\")
    .replaceAll("%", "%%")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replace(/['"]/g, (quote) => `\\${quote}`)
    .replaceAll("\n", "\\n")
    .replace(/^[@?]/, (sign) => `\\${sign}`);
  const placed = escaped.replace(/\{(\w+)\}/g, (part, name: string) => {
    const index = names.indexOf(name);
    return index < 0 ? part : `%${index + 1}$s`;
  });
  // Without values, Android shows the text as it is.
  return names.length === 0 ? placed.replaceAll("%%", "%") : placed;
}

/** An icon that consists of filled paths only, as those of `@sharely/brand` do. */
export function toVectorDrawable(svg: string, sizeDp: number): string {
  const [, size] = /viewBox="0 0 (\d+) \1"/.exec(svg) ?? [];
  const paths = [...svg.matchAll(/<path ([^>]*?)\/>/g)].map(([, attributes = ""]) => {
    const get = (name: string) => new RegExp(`(?:^| )${name}="([^"]*)"`).exec(attributes)?.[1];
    const parts = [`android:fillColor="${full(get("fill") ?? "#000")}"`];
    if (get("fill-rule") === "evenodd") parts.push('android:fillType="evenOdd"');
    const opacity = get("fill-opacity");
    if (opacity) parts.push(`android:fillAlpha="${opacity}"`);
    parts.push(`android:pathData="${get("d")}"`);
    return `    <path ${parts.join(" ")} />`;
  });
  const others = svg.replace(/<path [^>]*?\/>/g, "").replace(/<\/?svg[^>]*>/g, "");
  if (!size || paths.length === 0 || others.trim() !== "") throw new Error("unexpected SVG");
  return [
    '<vector xmlns:android="http://schemas.android.com/apk/res/android"',
    `    android:width="${sizeDp}dp" android:height="${sizeDp}dp"`,
    `    android:viewportWidth="${size}" android:viewportHeight="${size}">`,
    ...paths,
    "</vector>",
  ].join("\n");
}

const full = (color: string) =>
  color.length === 4 ? color.replace(/[0-9a-f]/gi, (digit) => digit + digit) : color;

const WOFF_HEADER = 44;
const WOFF_ENTRY = 20;
const HEADER = 12;
const ENTRY = 16;

/** Android reads no WOFF, which is a TrueType font with packed tables. */
export function woffToTtf(woff: Buffer): Buffer {
  if (woff.toString("latin1", 0, 4) !== "wOFF") throw new Error("not a WOFF font");
  const count = woff.readUInt16BE(12);
  const tables = Array.from({ length: count }, (_, index) => {
    const at = WOFF_HEADER + index * WOFF_ENTRY;
    const [offset, packed, length] = [4, 8, 12].map((field) => woff.readUInt32BE(at + field));
    const data = woff.subarray(offset, (offset ?? 0) + (packed ?? 0));
    return {
      tag: woff.subarray(at, at + 4),
      checksum: woff.subarray(at + 16, at + 20),
      data: packed === length ? data : inflateSync(data),
    };
  });
  const power = Math.floor(Math.log2(count));
  const header = Buffer.alloc(HEADER);
  woff.copy(header, 0, 4, 8);
  header.writeUInt16BE(count, 4);
  header.writeUInt16BE(2 ** power * ENTRY, 6);
  header.writeUInt16BE(power, 8);
  header.writeUInt16BE((count - 2 ** power) * ENTRY, 10);

  let offset = HEADER + count * ENTRY;
  const directory: Buffer[] = [];
  const contents: Buffer[] = [];
  for (const { tag, checksum, data } of tables) {
    const place = Buffer.alloc(8);
    place.writeUInt32BE(offset, 0);
    place.writeUInt32BE(data.length, 4);
    directory.push(tag, checksum, place);
    const padding = Buffer.alloc((4 - (data.length % 4)) % 4);
    contents.push(data, padding);
    offset += data.length + padding.length;
  }
  return Buffer.concat([header, ...directory, ...contents]);
}
