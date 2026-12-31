import type { LandingLocale } from "@sharely/i18n/landing";
import type { ImageMetadata } from "astro";
import androidEn from "./assets/screens/android-timeline-en.png";
import androidKo from "./assets/screens/android-timeline-ko.png";
import pairEn from "./assets/screens/windows-pair-en.png";
import pairKo from "./assets/screens/windows-pair-ko.png";
import windowsEn from "./assets/screens/windows-timeline-en.png";
import windowsKo from "./assets/screens/windows-timeline-ko.png";

/** Pictures of the real apps, taken with `pnpm --filter @sharely/device capture`. */
export const captures: Record<
  LandingLocale,
  Record<"windows" | "android" | "pair", ImageMetadata>
> = {
  ko: { windows: windowsKo, android: androidKo, pair: pairKo },
  en: { windows: windowsEn, android: androidEn, pair: pairEn },
};
