// Makes the Android resources from the sources that all apps share: texts, colours, icons and fonts.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Locale, type MessageKey, messages } from "@sharely/i18n";
import { type SemanticColors, semanticColors } from "@sharely/tokens";
import { toAndroidText, toVectorDrawable, woffToTtf } from "./convert.ts";

const OUT = join(import.meta.dirname, "..", "android", "app", "shared-res");

/** What the native part says. Everything else is on the page. */
const TEXTS: readonly MessageKey[] = [
  "common.cancel",
  "compose.clipboard",
  "compose.clipboardEmpty",
  "hud.alone",
  "hud.nothing",
  "hud.offline",
  "hud.protected",
  "hud.sendOnce",
  "hud.sent",
  "item.copied",
  "item.copy",
  "item.failedDenied",
  "item.failedTooLarge",
  "item.notCopied",
  "item.receivingPercent",
  "item.sending",
  "item.sendingPercent",
  "notice.file",
  "notice.image",
  "notice.link",
  "notice.tapToCopy",
  "notice.text",
  "notice.unknown",
  "phone.accessDescription",
  "phone.autoStopped",
  "phone.autoStoppedBody",
  "phone.camera",
  "phone.channelItems",
  "phone.channelProblems",
  "phone.channelTransfers",
  "phone.everywhere",
  "phone.files",
  "phone.preparing",
  "phone.sendTo",
  "phone.transferring",
  "send.storageFull",
  "send.storageUnavailable",
  "start.update",
  "timeline.gone",
  "timeline.shortcut",
  "tray.open",
];
const COLORS: readonly (keyof SemanticColors)[] = [
  "accent",
  "accent-text",
  "bg",
  "ink",
  "line",
  "muted",
  "on-accent",
  "scrim",
  "surface",
];

function write(path: string, content: string | Uint8Array) {
  const file = join(OUT, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

const xml = (body: string) => `<?xml version="1.0" encoding="utf-8"?>\n${body}\n`;
const values = (lines: readonly string[]) =>
  xml(`<resources>\n${lines.map((line) => `    ${line}`).join("\n")}\n</resources>`);

const nameOf = (key: string) =>
  key
    .replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)
    .replaceAll(".", "_")
    .replaceAll("-", "_");

function strings(locale: Locale): string {
  return values(
    TEXTS.map((key) => {
      // The order of the Korean text, so that both languages take their values in the same order.
      const names = [...messages.ko[key].matchAll(/\{(\w+)\}/g)].map(([, name]) => name ?? "");
      return `<string name="${nameOf(key)}">${toAndroidText(messages[locale][key], names)}</string>`;
    }),
  );
}

/** Android writes the opacity first, CSS last. */
const colorOf = (color: string) =>
  color.length === 9 ? `#${color.slice(7)}${color.slice(1, 7)}` : color;
/** Like the pages, which are dark whatever the system says. */
const colors = values(
  COLORS.map((name) => {
    const color = colorOf(semanticColors.dark[name]);
    return `<color name="${nameOf(name)}">${color}</color>`;
  }),
);

const read = (specifier: string) => readFileSync(fileURLToPath(import.meta.resolve(specifier)));
const icon = (name: string, sizeDp: number) =>
  xml(toVectorDrawable(read(`@sharely/brand/icons/android-${name}.svg`).toString(), sizeDp));
/** The Korean family also has the Latin letters. */
const font = (weight: string) =>
  woffToTtf(read(`@ibm/plex-sans-kr/fonts/complete/woff/hinted/IBMPlexSansKR-${weight}.woff`));

rmSync(OUT, { recursive: true, force: true });
write("values/strings.xml", strings("en"));
write("values-ko/strings.xml", strings("ko"));
write("values/colors.xml", colors);
write("drawable/ic_launcher_foreground.xml", icon("foreground", 108));
write("drawable/ic_launcher_monochrome.xml", icon("monochrome", 108));
write("drawable/ic_notification.xml", icon("notification", 24));
write("font/plex_regular.ttf", font("Regular"));
write("font/plex_semibold.ttf", font("SemiBold"));
