export type Visitor =
  /** Opened from the Home Screen of an iPhone or iPad. The only place where the app runs. */
  | { kind: "app"; device: "iPhone" | "iPad" }
  | { kind: "install"; browser: "page-menu" | "more-button" | "share-button" | "not-safari" }
  | { kind: "computer" };

export interface VisitorSigns {
  userAgent: string;
  touchPoints: number;
  isStandalone: boolean;
}

/** Browsers and apps on iOS that show pages, but add nothing to the Home Screen as Safari does. */
const OTHER_BROWSERS =
  /CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|DuckDuckGo|Brave|Whale|SamsungBrowser|GSA\/|KAKAOTALK|NAVER|DaumApps|Instagram|FBA[NV]|Threads|Barcelona|Line\/|Twitter|MicroMessenger|Snapchat|TikTok|musical_ly/i;

/** Android and an old iOS never get here: the server answers them with pages of its own. */
export function visitorOf(signs: VisitorSigns): Visitor {
  const { userAgent, touchPoints, isStandalone } = signs;
  // Safari on an iPad says that it is a Mac, but no Mac has a touch screen.
  const isIpad = /iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1);
  if (!isIpad && !/iPhone|iPod/.test(userAgent)) return { kind: "computer" };
  if (isStandalone) return { kind: "app", device: isIpad ? "iPad" : "iPhone" };
  // The version of iOS in there stopped at 18. Only Safari says its own.
  const version = /Version\/(\d+)/.exec(userAgent)?.[1];
  if (version === undefined || OTHER_BROWSERS.test(userAgent)) {
    return { kind: "install", browser: "not-safari" };
  }
  if (isIpad || Number(version) < 26) return { kind: "install", browser: "share-button" };
  return { kind: "install", browser: Number(version) === 26 ? "more-button" : "page-menu" };
}

export function readSigns(): VisitorSigns {
  return {
    userAgent: navigator.userAgent,
    touchPoints: navigator.maxTouchPoints,
    isStandalone: matchMedia("(display-mode: standalone)").matches,
  };
}
