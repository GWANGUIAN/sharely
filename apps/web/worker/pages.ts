import { lockupPaths } from "@sharely/brand/logo-paths";
import { type Locale, translate } from "@sharely/i18n";
import { font, fontWeight, radius, text, themes } from "@sharely/tokens";

const { dark } = themes;

/** Everything in one file: these pages load nothing else, and need no script. */
const styles = `
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100vh; padding: 40px 20px;
    background: ${dark.bg}; color: ${dark.ink};
    font: ${fontWeight.normal} ${text.body.join("/")} ${font.body};
    word-break: keep-all; overflow-wrap: anywhere;
  }
  main { max-width: 400px; margin: auto; }
  svg { display: block; height: 44px; }
  h1 { margin: 24px 0 8px; font-size: ${text.title[0]}; line-height: ${text.title[1]}; font-weight: ${fontWeight.semibold}; }
  p { margin: 0; color: ${dark.muted}; }
  a {
    display: flex; align-items: center; justify-content: center;
    min-height: 52px; margin-top: 24px; border-radius: ${radius.button};
    background: ${dark.accent}; color: ${dark["on-accent"]};
    font-weight: ${fontWeight.semibold}; text-decoration: none;
  }
  a:focus-visible { outline: 2px solid ${dark["accent-text"]}; outline-offset: 2px; }
`;

const { viewBox, gradient, ...logo } = lockupPaths;
const logoSvg = `<svg viewBox="${viewBox}" role="img" aria-label="Sharely"><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="${gradient.x1}" y1="${gradient.y1}" x2="${gradient.x2}" y2="${gradient.y2}"><stop stop-color="${dark["logo-title-from"]}"/><stop offset="1" stop-color="${dark["logo-title-to"]}"/></linearGradient><path fill="${dark["logo-body"]}" d="${logo.body}"/><path fill="${dark["logo-overlap"]}" d="${logo.overlap}"/><path fill="url(#g)" d="${logo.title}"/></svg>`;

interface PageText {
  title: string;
  body: string;
  action?: { label: string; href: string };
}

/** Only our own texts go in here, so nothing has to be escaped. */
const page = (locale: Locale, { title, body, action }: PageText) =>
  `<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="theme-color" content="${dark.bg}">
<link rel="icon" href="data:,">
<title>Sharely</title>
<style>${styles}</style>
</head>
<body>
<main>${logoSvg}<h1>${title}</h1><p>${body}</p>${action ? `<a href="${action.href}">${action.label}</a>` : ""}</main>
</body>
</html>`;

/** All that an Android phone ever gets from here. */
export const androidPage = (locale: Locale) =>
  page(locale, {
    title: translate(locale, "visit.androidTitle"),
    body: translate(locale, "visit.androidBody"),
    action: { label: translate(locale, "visit.androidAction"), href: "/download/android" },
  });

/** For an iPhone that cannot add an app with notifications to its Home Screen. */
export const oldSystemPage = (locale: Locale) =>
  page(locale, {
    title: translate(locale, "install.oldTitle"),
    body: translate(locale, "install.oldBody"),
  });

export const notReadyPage = (locale: Locale) =>
  page(locale, {
    title: translate(locale, "visit.notReady"),
    body: translate(locale, "visit.notReadyBody"),
  });
