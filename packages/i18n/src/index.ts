import { en } from "./messages/en.ts";
import { ko } from "./messages/ko.ts";

export type MessageKey = keyof typeof ko;
export type Locale = "ko" | "en";

export const messages: Record<Locale, Record<MessageKey, string>> = { ko, en };

export function translate(locale: Locale, key: MessageKey): string {
  return messages[locale][key];
}
