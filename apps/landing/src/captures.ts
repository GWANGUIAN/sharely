import type { LandingLocale } from "@sharely/i18n/landing";
import type { ImageMetadata } from "astro";
import androidEn from "./assets/captures/android-timeline-en.png";
import androidKo from "./assets/captures/android-timeline-ko.png";
import windowsEn from "./assets/captures/windows-timeline-en.png";
import windowsKo from "./assets/captures/windows-timeline-ko.png";

/** Pictures of the real apps, taken with `pnpm --filter @sharely/device capture`. */
export const captures: Record<LandingLocale, { windows: ImageMetadata; android: ImageMetadata }> = {
  ko: { windows: windowsKo, android: androidKo },
  en: { windows: windowsEn, android: androidEn },
};
