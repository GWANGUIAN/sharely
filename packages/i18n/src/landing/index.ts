import type { Locale } from "../index.ts";
import { en } from "./en.ts";
import { ko } from "./ko.ts";

export type LandingLocale = Locale;
export type LandingKey = keyof typeof ko;

/** Texts of sharely.stream. Apart from `messages`, so that the apps do not carry them. */
export const landingMessages: Record<Locale, Record<LandingKey, string>> = { ko, en };
