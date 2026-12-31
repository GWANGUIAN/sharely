// pnpm --filter @sharely/landing ribbon
// Cuts the ribbon of the first screen out of its picture (L-01) and into two layers, so that a
// device can stand inside the fold: `ribbon-back` behind it, `ribbon-front` before it.
import { fileURLToPath } from "node:url";
import sharp, { type Sharp } from "sharp";

const SOURCE = new URL("../../../packages/brand/generated/landing-hero.png", import.meta.url);
/** The picture is only 1586px wide. Enlarged before cutting, its edges stay sharp on any screen. */
const ENLARGE = 2;
/** The blue channel: the background stays below 25, the darkest part of the ribbon is above 110. */
const [EMPTY, FULL] = [52, 84];
/** Upper edge of the front part, in pixels of the source. The middle follows the inner edge. */
const FRONT =
  "M0 992 V0 H60 V779 H968 L1060 768 L1140 754 Q1190 742 1235 722 L1290 696 Q1360 660 1450 632 H1586 V992 Z";

const source = sharp(fileURLToPath(SOURCE)).removeAlpha();
const { width, height } = await source.metadata();
const size = { width: width * ENLARGE, height: height * ENLARGE };
const colors = await source
  .median(5) // Takes the grain out and leaves the edges.
  .resize({ ...size, kernel: "lanczos3" })
  .raw()
  .toBuffer();

const ribbon = Buffer.alloc(size.width * size.height * 4);
for (let pixel = 0; pixel < size.width * size.height; pixel++) {
  const [red = 0, green = 0, blue = 0] = colors.subarray(pixel * 3, pixel * 3 + 3);
  const cover = Math.min(1, Math.max(0, (blue - EMPTY) / (FULL - EMPTY)));
  // Pixels at the edge are part background. Without this they would leave a dark line.
  const lift = cover > 0 && blue < 110 ? 110 / blue : 1;
  ribbon.set([red * lift, green * lift, blue * lift, cover * 255].map(Math.round), pixel * 4);
}

const mask = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${size.width}" height="${size.height}"><path d="${FRONT}"/></svg>`,
);
const raw = { ...size, channels: 4 } as const;
const save = async (name: string, picture: Sharp) => {
  const path = fileURLToPath(new URL(`../src/assets/${name}.webp`, import.meta.url));
  const { size: bytes } = await picture
    .webp({ quality: 88, alphaQuality: 90, effort: 6 })
    .toFile(path);
  console.log(path, `${Math.round(bytes / 1024)} kB`);
};
await save("ribbon-back", sharp(ribbon, { raw }));
await save("ribbon-front", sharp(ribbon, { raw }).composite([{ input: mask, blend: "dest-in" }]));
