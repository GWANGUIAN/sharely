// Writes ../review/icons.png: every icon on dark and light backgrounds.
import fs from "node:fs";
import path from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { BRAND_DIR, encodePng, ICONS_DIR } from "./lib.mjs";
import { readIco } from "./verify.mjs";

const read = (name) => fs.readFileSync(path.join(ICONS_DIR, name));
const uri = (type, data) => `data:image/${type};base64,${data.toString("base64")}`;
const image = (href, x, y, w, h = w) =>
  `<image href="${href}" x="${x}" y="${y}" width="${w}" height="${h}" image-rendering="optimizeSpeed"/>`;
const label = (text, x, y, color) =>
  `<text x="${x}" y="${y}" font-family="Segoe UI, Arial, sans-serif" font-size="15" fill="${color}">${text}</text>`;

const W = 1500;
const H = 1200;
let out = "";
for (const [i, theme] of ["dark", "light"].entries()) {
  const dark = theme === "dark";
  const x0 = i * (W / 2);
  const ink = dark ? "#fff" : "#000";
  out += `<rect x="${x0}" width="${W / 2}" height="${H}" fill="${dark ? "#202020" : "#f3f3f3"}"/>`;
  let y = 10;
  const icoRow = (name, sizes) => {
    out += label(name, x0 + 12, y + 14, ink);
    let x = x0 + 12;
    for (const entry of readIco(read(name))
      .filter((e) => sizes.includes(e.width))
      .sort((a, b) => a.width - b.width)) {
      const href = uri("png", encodePng(entry));
      out +=
        image(href, x, y + 24, entry.width) +
        image(href, x + entry.width + 6, y + 24, entry.width * 4);
      x += entry.width * 5 + 22;
    }
    y += Math.max(...sizes) * 4 + 34;
  };
  icoRow("app-icon.ico", [16, 20, 24, 32]);
  for (const s of ["", "-paused", "-offline"])
    icoRow(`tray${s}${dark ? "" : "-light"}.ico`, [16, 20, 24, 32]);
  let x = x0 + 12;
  if (!dark) {
    out += label("macOS templates 18 / 36", x, y + 14, ink);
    for (const n of ["tray", "trayPaused", "trayOffline"]) {
      out +=
        image(uri("png", read(`${n}Template.png`)), x, y + 24, 72) +
        image(uri("png", read(`${n}Template@2x.png`)), x + 80, y + 24, 108);
      x += 215;
    }
  } else {
    out += label("android-notification / mono-white", x, y + 14, ink);
    out +=
      image(uri("svg+xml", read("android-notification.svg")), x, y + 24, 96) +
      image(uri("svg+xml", read("logo-mono-white.svg")), x + 120, y + 24, 110);
  }
  y += 145;
  x = x0 + 12;
  for (const n of ["app-icon.png", "apple-touch-icon.png", "pwa-512.png"]) {
    out += label(n, x, y + 14, ink) + image(uri("png", read(n)), x, y + 24, 170);
    x += 190;
  }
  y += 205;
  const fg = uri("svg+xml", read(dark ? "android-foreground.svg" : "android-monochrome.svg"));
  // Circle mask of 72dp out of 108dp, plus the 66dp safe zone.
  out += `<circle cx="${x0 + 97}" cy="${y + 95}" r="85" fill="${dark ? "#FFFFFF" : "#d6e6f8"}"/>${image(fg, x0 + 97 - 127.5, y + 95 - 127.5, 255)}<circle cx="${x0 + 97}" cy="${y + 95}" r="77.9" fill="none" stroke="#f55"/>`;
  out += image(
    uri("svg+xml", read(dark ? "logo-lockup-on-dark.svg" : "logo-lockup.svg")),
    x0 + 215,
    y + 40,
    480,
    120,
  );
}
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}">${out}</svg>`;
const target = path.join(BRAND_DIR, "review", "icons.png");
fs.writeFileSync(target, new Resvg(svg).render().asPng());
console.log(target);
