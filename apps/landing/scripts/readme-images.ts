// pnpm --filter @sharely/landing build && pnpm --filter @sharely/landing readme-images
// Photographs the first screen of the built page for README.md and README.en.md.
import { fileURLToPath } from "node:url";
import { landingMessages } from "@sharely/i18n/landing";
import { preview } from "astro";
import { chromium } from "playwright";
import sharp from "sharp";

const server = await preview({
  root: fileURLToPath(new URL("..", import.meta.url)),
  logLevel: "error",
});
const browser = await chromium.launch();
await Promise.all(
  Object.keys(landingMessages).map(async (locale) => {
    const page = await browser.newPage({
      viewport: { width: 1360, height: 850 },
      deviceScaleFactor: 1.5,
      reducedMotion: "reduce",
    });
    await page.goto(`http://localhost:${server.port}/${locale}`, { waitUntil: "networkidle" });
    // Its links would look as if they could be pressed.
    await page.addStyleTag({ content: "header nav { visibility: hidden; }" });
    const path = fileURLToPath(
      new URL(`../../../docs/assets/readme-${locale}.webp`, import.meta.url),
    );
    // Rounded corners, so that it also sits well on the light theme of GitHub.
    const corners = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="2040" height="1275"><rect width="2040" height="1275" rx="36"/></svg>',
    );
    const { size } = await sharp(await page.screenshot())
      .composite([{ input: corners, blend: "dest-in" }])
      .webp({ quality: 86, effort: 6 })
      .toFile(path);
    console.log(path, `${Math.round(size / 1024)} kB`);
  }),
);
await browser.close();
await server.stop();
