import { en } from "./messages/en.ts";
import { ko } from "./messages/ko.ts";

export { type Picture, pictureOf } from "./pictures.ts";

export type MessageKey = keyof typeof ko;
export type Locale = "ko" | "en";

export const messages: Record<Locale, Record<MessageKey, string>> = { ko, en };

/** The names between braces in a message, for example `device` in `"{device}(으)로 보냄"`. */
type ParamsIn<Text extends string> = Text extends `${string}{${infer Name}}${infer Rest}`
  ? Name | ParamsIn<Rest>
  : never;

type Arguments<Key extends MessageKey> = [ParamsIn<(typeof ko)[Key]>] extends [never]
  ? []
  : [params: Record<ParamsIn<(typeof ko)[Key]>, string | number>];

/** Returns the text for a key. Messages with `{name}` parts require those values. */
export function translate<Key extends MessageKey>(
  locale: Locale,
  key: Key,
  ...[params]: Arguments<Key>
): string {
  const values = new Map<string, string | number>(Object.entries(params ?? {}));
  return messages[locale][key].replace(/\{(\w+)\}/g, (part, name: string) =>
    String(values.get(name) ?? part),
  );
}

/** Picks the first supported language from a list such as `navigator.languages`. */
export function resolveLocale(preferred: readonly string[]): Locale {
  for (const tag of preferred) {
    const language = tag.toLowerCase().split("-")[0];
    if (language === "ko" || language === "en") return language;
  }
  return "en";
}

export type Translate = <Key extends MessageKey>(key: Key, ...params: Arguments<Key>) => string;

/** `translate` with the language already chosen. */
export function translator(locale: Locale): Translate {
  return (key, ...params) => translate(locale, key, ...params);
}
