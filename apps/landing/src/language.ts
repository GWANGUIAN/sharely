import type { Locale } from "@sharely/i18n";

export const LANGUAGE_KEY = "sharely-language";

/** The language that was chosen before, or else the first one of the browser that we have. */
export function languageOf(chosen: string | null, preferred: readonly string[]): Locale {
  for (const tag of [chosen ?? "", ...preferred]) {
    const language = tag.toLowerCase().split("-")[0];
    if (language === "ko" || language === "en") return language;
  }
  return "en";
}
