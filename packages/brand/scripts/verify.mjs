// Checks the generated icons against docs/assets/image-prompts.md. Exits with 1 on failure.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import zlib from "node:zlib";
import { lockupPaths, logoPaths } from "../logo-paths.ts";
import { build } from "./build.mjs";
import { BRAND_DIR, ICNS_TYPES, ICONS_DIR, renderPixels } from "./lib.mjs";

/** Decodes the unfiltered 8-bit RGB/RGBA PNGs that build.mjs writes. */
export function readPng(buffer) {
  if (buffer.toString("latin1", 1, 4) !== "PNG") throw new Error("Not a PNG");
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  const channels = { 2: 3, 6: 4 }[buffer[25]];
  if (!channels || buffer[24] !== 8) throw new Error("Unexpected PNG format");
  const idat = [];
  for (let at = 8; at < buffer.length; at += buffer.readUInt32BE(at) + 12) {
    if (buffer.toString("latin1", at + 4, at + 8) === "IDAT")
      idat.push(buffer.subarray(at + 8, at + 8 + buffer.readUInt32BE(at)));
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const data = Buffer.alloc(width * height * 4, 255);
  for (let y = 0; y < height; y++) {
    const row = y * (width * channels + 1);
    if (raw[row] !== 0) throw new Error("Unexpected PNG filter");
    for (let x = 0; x < width; x++)
      raw.copy(data, (y * width + x) * 4, row + 1 + x * channels, row + 1 + (x + 1) * channels);
  }
  return { width, height, channels, data };
}

export function readIco(buffer) {
  if (buffer.readUInt32LE(0) !== 0x00010000) throw new Error("Not an ICO");
  return Array.from({ length: buffer.readUInt16LE(4) }, (_, i) => {
    const at = 6 + i * 16;
    const declared = buffer[at] || 256;
    const body = buffer.subarray(
      buffer.readUInt32LE(at + 12),
      buffer.readUInt32LE(at + 12) + buffer.readUInt32LE(at + 8),
    );
    if (body[0] === 0x89) {
      const image = readPng(body);
      if (image.width !== declared) throw new Error("ICO directory size mismatch");
      return image;
    }
    const width = body.readInt32LE(4);
    const height = body.readInt32LE(8) / 2;
    if (width !== declared || height !== declared) throw new Error("ICO directory size mismatch");
    const data = Buffer.alloc(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const from = 40 + ((height - 1 - y) * width + x) * 4;
        const to = (y * width + x) * 4;
        data[to] = body[from + 2];
        data[to + 1] = body[from + 1];
        data[to + 2] = body[from];
        data[to + 3] = body[from + 3];
      }
    }
    return { width, height, channels: 4, data };
  });
}

/** Points where alpha crosses 50% between neighbouring pixels. */
function outline({ width, height, data }) {
  const alpha = (x, y) => data[(y * width + x) * 4 + 3] / 255;
  const points = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const a = alpha(x, y);
      if (x + 1 < width) {
        const b = alpha(x + 1, y);
        if (a >= 0.5 !== b >= 0.5) points.push([x + (0.5 - a) / (b - a), y]);
      }
      if (y + 1 < height) {
        const b = alpha(x, y + 1);
        if (a >= 0.5 !== b >= 0.5) points.push([x, y + (0.5 - a) / (b - a)]);
      }
    }
  }
  return points;
}

function maxDistance(from, to) {
  let worst = 0;
  for (const [x, y] of from) {
    let best = Infinity;
    for (const [u, v] of to) best = Math.min(best, (x - u) ** 2 + (y - v) ** 2);
    worst = Math.max(worst, best);
  }
  return Math.sqrt(worst);
}

function verify() {
  let failed = 0;
  const check = (ok, message) => {
    if (!ok) failed++;
    console.log(`${ok ? "ok  " : "FAIL"} ${message}`);
  };
  const read = (name) => fs.readFileSync(path.join(ICONS_DIR, name));

  // 1. Logo outline against the original PNG.
  const source = fs
    .readFileSync(path.join(BRAND_DIR, "source/app_icon_1024.png"))
    .toString("base64");
  const original = renderPixels(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><image href="data:image/png;base64,${source}" width="1024" height="1024"/></svg>`,
    1024,
  );
  const master = renderPixels(fs.readFileSync(path.join(BRAND_DIR, "logo-mark.svg"), "utf8"), 1024);
  const [a, b] = [outline(original), outline(master)];
  const [there, back] = [maxDistance(a, b), maxDistance(b, a)];
  check(
    Math.max(there, back) <= 2,
    `outline difference ${there.toFixed(2)}px / ${back.toFixed(2)}px (limit 2px)`,
  );

  // 2. Every file exists and is identical when rebuilt.
  const files = build();
  for (const [name, data] of files) {
    const file = path.join(ICONS_DIR, name);
    check(
      fs.existsSync(file) && fs.readFileSync(file).equals(data),
      `${name} exists and rebuilds identically`,
    );
  }
  const extra = fs.readdirSync(ICONS_DIR).filter((n) => !files.has(n));
  check(extra.length === 0, `no unknown files in icons/ ${extra.join(", ")}`);

  // 3. Sizes and formats.
  const pngs = {
    "app-icon.png": 1024,
    "apple-touch-icon.png": 180,
    "pwa-192.png": 192,
    "pwa-512.png": 512,
    "pwa-maskable-512.png": 512,
  };
  for (const n of ["tray", "trayPaused", "trayOffline"])
    Object.assign(pngs, { [`${n}Template.png`]: 18, [`${n}Template@2x.png`]: 36 });
  for (const [name, size] of Object.entries(pngs)) {
    const p = readPng(read(name));
    check(p.width === size && p.height === size, `${name} ${p.width}x${p.height}`);
    if (/app-icon|apple|pwa/.test(name)) {
      const top = (10 * size + size / 2) * 4;
      check(p.data.readUInt32BE(top) === 0xffffffff, `${name} has a white background`);
    }
    if (/apple|maskable/.test(name)) check(p.channels === 3, `${name} has no alpha channel`);
    if (/Template/.test(name)) {
      let black = true;
      for (let i = 0; i < p.data.length; i += 4)
        if (p.data[i + 3] && p.data[i] + p.data[i + 1] + p.data[i + 2]) black = false;
      check(black, `${name} is black and transparent only`);
    }
  }
  const icos = { "app-icon.ico": [16, 20, 24, 32, 40, 48, 64, 256], "favicon.ico": [16, 32, 48] };
  for (const s of ["", "-paused", "-offline"])
    for (const t of ["", "-light"]) icos[`tray${s}${t}.ico`] = [16, 20, 24, 32];
  for (const [name, sizes] of Object.entries(icos)) {
    const found = readIco(read(name)).map((e) => e.width);
    check(
      [...found].sort((x, y) => x - y).join() === sizes.join(),
      `${name} layers ${found.join(", ")}`,
    );
  }
  for (const e of readIco(read("app-icon.ico"))) {
    const top = (e.width / 2) * 4; // middle of the first row
    check(
      e.data.readUInt32BE(top) === 0xffffffff,
      `app-icon.ico ${e.width}px has a white background`,
    );
  }
  check(readIco(read("app-icon.ico"))[0].width === 32, "app-icon.ico starts with the 32px layer");
  const icns = read("app-icon.icns");
  const found = [];
  for (let at = 8; at < icns.length; at += icns.readUInt32BE(at + 4)) {
    const type = icns.toString("latin1", at, at + 4);
    const body = icns.subarray(at + 8, at + icns.readUInt32BE(at + 4));
    if (body.toString("latin1", 0, 4) === "ARGB") {
      let decoded = 0;
      for (let i = 4; i < body.length; i += body[i] + 2) decoded += body[i] + 1;
      found.push([type, Math.sqrt(decoded / 4)]);
    } else found.push([type, readPng(body).width]);
  }
  check(
    icns.readUInt32BE(4) === icns.length && JSON.stringify(found) === JSON.stringify(ICNS_TYPES),
    `app-icon.icns ${found.map((f) => f.join(":")).join(" ")}`,
  );

  // 4. Safe zones: farthest visible pixel from the centre.
  const reach = (image, background) => {
    let worst = 0;
    for (let i = 0; i < image.width * image.height; i++) {
      const p = image.data.subarray(i * 4, i * 4 + 4);
      const visible = background
        ? p[0] !== background[0] || p[1] !== background[1] || p[2] !== background[2]
        : p[3] > 0;
      if (visible)
        worst = Math.max(
          worst,
          Math.hypot(
            (i % image.width) + 0.5 - image.width / 2,
            Math.floor(i / image.width) + 0.5 - image.height / 2,
          ),
        );
    }
    return worst / image.width;
  };
  for (const name of ["android-foreground.svg", "android-monochrome.svg"]) {
    const dp = reach(renderPixels(read(name).toString(), 1080)) * 108;
    check(dp <= 33, `${name} reaches ${dp.toFixed(1)}dp (safe zone 33dp)`);
  }
  const mask = reach(readPng(read("pwa-maskable-512.png")), [0xff, 0xff, 0xff]);
  check(mask <= 0.4, `pwa-maskable-512.png reaches ${(mask * 100).toFixed(1)}% (safe zone 40%)`);
  const logo = fs.readFileSync(path.join(BRAND_DIR, "logo-mark.svg"), "utf8");
  check(
    logo.includes(`d="${logoPaths.body}"`) && logo.includes(`d="${logoPaths.overlap}"`),
    "logo-paths.ts matches logo-mark.svg",
  );
  const lockup = read("logo-lockup.svg").toString();
  const { viewBox, body, overlap, title, gradient } = lockupPaths;
  check(
    [
      `viewBox="${viewBox}"`,
      ...[body, overlap, title].map((d) => ` d="${d}"`),
      `x1="${gradient.x1}" y1="${gradient.y1}" x2="${gradient.x2}" y2="${gradient.y2}"`,
    ].every((part) => lockup.includes(part)),
    "logo-paths.ts matches logo-lockup.svg",
  );
  return failed;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const failed = verify();
  console.log(failed ? `${failed} check(s) failed` : "All checks passed");
  process.exitCode = failed ? 1 : 0;
}
