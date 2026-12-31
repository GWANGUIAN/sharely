import type { Locale } from "../index.ts";
import { en } from "./en.ts";
import { ko } from "./ko.ts";

export type LandingLocale = Locale;

/** Texts of sharely.stream. Apart from `messages`, so that the apps do not carry them. */
export const landingMessages: Record<Locale, Record<keyof typeof ko, string>> = { ko, en };
