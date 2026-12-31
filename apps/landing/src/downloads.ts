import type { LandingKey } from "@sharely/i18n/landing";

export type Platform = "windows" | "mac" | "android" | "iphone";

const APP = "https://app.sharely.stream";

export interface Download {
  platform: Platform;
  href: string;
  action: LandingKey;
  needs: LandingKey;
  note: LandingKey;
}

/** The addresses always lead to the newest release, see docs/architecture/release.md. */
export const downloads: readonly Download[] = [
  {
    platform: "windows",
    href: `${APP}/download/windows`,
    action: "download.windows",
    needs: "download.windowsNeeds",
    note: "download.windowsNote",
  },
  {
    platform: "mac",
    href: `${APP}/download/macos`,
    action: "download.mac",
    needs: "download.macNeeds",
    note: "download.macNote",
  },
  {
    platform: "android",
    href: `${APP}/download/android`,
    action: "download.android",
    needs: "download.androidNeeds",
    note: "download.androidNote",
  },
  {
    platform: "iphone",
    href: APP,
    action: "download.iphone",
    needs: "download.iphoneNeeds",
    note: "download.iphoneNote",
  },
];
