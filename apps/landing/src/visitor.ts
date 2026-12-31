import type { Platform } from "./downloads.ts";

export interface Visitor {
  userAgent: string;
  touchPoints: number;
}

/** Which of our apps fits this device. Nothing for the others, such as Linux. */
export function platformOf({ userAgent, touchPoints }: Visitor): Platform | null {
  if (/Android/.test(userAgent)) return "android";
  if (/iPhone|iPod/.test(userAgent)) return "iphone";
  // An iPad says that it is a Mac, but no Mac has a touch screen.
  if (/Macintosh/.test(userAgent)) return touchPoints > 1 ? null : "mac";
  if (/Windows NT/.test(userAgent)) return "windows";
  return null;
}
