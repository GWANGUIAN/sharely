// pnpm --filter @sharely/landing share-images
// Makes the picture that messengers show for a link, from L-04, the logo and the title.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { landingMessages } from "@sharely/i18n/landing";
import { themes } from "@sharely/tokens";
import { webkit } from "playwright";
import sharp from "sharp";

const brand = new URL("../../../packages/brand/", import.meta.url);
const ui = createRequire(new URL("../../../packages/ui/package.json", import.meta.url));
const dataUrl = (type: string, bytes: Buffer) => `data:${type};base64,${bytes.toString("base64")}`;
const background = dataUrl(
  "image/png",
  readFileSync(new URL("generated/og-background.png", brand)),
);
const logo = dataUrl(
  "image/svg+xml",
  readFileSync(new URL("icons/logo-lockup-on-dark.svg", brand)),
);
/** All of Hangul in one file. The files for browsers are split into many small ones. */
const korean = createRequire(new URL("../../android/package.json", import.meta.url)).resolve(
  "@ibm/plex-sans-kr/fonts/complete/woff2/hinted/IBMPlexSansKR-SemiBold.woff2",
);
const latin = ui.resolve("@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-600-normal.woff2");
const font = (name: string, path: string) =>
  `@font-face { font-family: ${name}; src: url(${dataUrl("font/woff2", readFileSync(path))}); }`;

const browser = await webkit.launch();
const page = await browser.newPage({
  viewport: { width: 1200, height: 630 },
  deviceScaleFactor: 2,
});
for (const [locale, text] of Object.entries(landingMessages)) {
  await page.setContent(`<style>
    ${font("latin", latin)} ${font("korean", korean)}
    body { margin: 0; height: 630px; background: url(${background}) right / cover; }
    img { position: absolute; left: 72px; top: 72px; height: 60px; }
    h1 { position: absolute; left: 72px; bottom: 64px; margin: 0; color: ${themes.dark.ink};
      font: 600 92px/1.18 latin, korean; letter-spacing: -0.03em; }
  </style><img src="${logo}" alt=""><h1>${text["hero.copy"]}<br>${text["hero.paste"]}</h1>`);
  await page.evaluate(() => document.fonts.ready);
  const path = fileURLToPath(new URL(`../public/share-${locale}.jpg`, import.meta.url));
  await sharp(await page.screenshot())
    .resize(1200, 630)
    .jpeg({ quality: 86, mozjpeg: true })
    .toFile(path);
  console.log(pathToFileURL(path).href);
}
await browser.close();
