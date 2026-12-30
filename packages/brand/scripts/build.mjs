// Builds every icon from ../logo-mark.svg and ../logo-mark-small.svg.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import opentype from "opentype.js";
import {
  BRAND_DIR,
  encodeIcns,
  encodeIco,
  encodePng,
  ICONS_DIR,
  MARK_HEIGHT,
  MARK_WIDTH,
  placeMark,
  readMark,
  renderPixels,
} from "./lib.mjs";

export const LOGO_PATHS_FILE = path.join(BRAND_DIR, "logo-paths.ts");
const BACKGROUND = "#FFFFFF";
const TITLE_ON_LIGHT = ["#39AFFF", "#1565C0"];
const TITLE_ON_DARK = ["#8FD3FF", "#39AFFF"];
const COLORS = {
  brand: null, // colours stored in the master files
  light: { body: "#1E88E5", overlap: "#0D5CA6" }, // light Windows taskbar
  inactive: { body: "#8B97A8", overlap: "#657184" },
  inactiveLight: { body: "#6B7788", overlap: "#495464" },
};
const OVERLAP_ALPHA = 0.55;

const large = readMark("logo-mark.svg");
const small = readMark("logo-mark-small.svg");
const markFor = (size) => (size < 32 ? small : large);
const svg = (size, inner) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}">${inner}</svg>`;

/** Rounds a height so that the centred mark starts and ends on whole pixels. */
function snap(size, fraction) {
  const height = Math.round(size * fraction);
  return (size - height) % 2 === 0 ? height : height + 1;
}

function colorMark(mark, size, height, colors) {
  const p = placeMark(mark, height, size / 2, size / 2);
  const c = colors ?? { body: mark.body.fill, overlap: mark.overlap.fill };
  return `<path fill="${c.body}" d="${p.body}"/><path fill="${c.overlap}" d="${p.overlap}"/>`;
}

/** One colour. The overlap is cut out of the body and drawn again at lower opacity. */
function monoMark(mark, size, height, color) {
  const p = placeMark(mark, height, size / 2, size / 2);
  return `<path fill="${color}" fill-rule="evenodd" d="${p.body}${p.overlap}"/><path fill="${color}" fill-opacity="${OVERLAP_ALPHA}" d="${p.overlap}"/>`;
}

function appIcon(size) {
  const height = snap(size, size < 32 ? 0.8 : 0.66);
  return svg(
    size,
    `<rect width="${size}" height="${size}" rx="${size * 0.225}" fill="${BACKGROUND}"/>${colorMark(markFor(size), size, height)}`,
  );
}

/** macOS grid: 824px plate inside a 1024px canvas. */
function macIcon(size) {
  const plate = snap(size, 824 / 1024);
  const inset = (size - plate) / 2;
  const height = snap(size, size < 32 ? 0.66 : 0.54);
  return svg(
    size,
    `<rect x="${inset}" y="${inset}" width="${plate}" height="${plate}" rx="${plate * 0.225}" fill="${BACKGROUND}"/>${colorMark(markFor(size), size, height)}`,
  );
}

const fullBleed = (size, fraction) =>
  svg(
    size,
    `<rect width="${size}" height="${size}" fill="${BACKGROUND}"/>${colorMark(large, size, snap(size, fraction))}`,
  );

/** Adds a status sign and clears a gap around it so it stays readable. */
function withStatus(size, inner, status, color) {
  if (status === "normal") return svg(size, inner);
  const u = size / 16;
  let cut;
  let sign;
  if (status === "paused") {
    const w = Math.round(2 * u);
    const h = Math.round(7 * u);
    const gap = Math.max(1, Math.round(1.5 * u));
    const y = size - h;
    const right = size - w;
    const left = right - gap - w;
    const pad = Math.max(1, Math.round(u));
    cut = `<rect x="${left - pad}" y="${y - pad}" width="${size}" height="${size}" fill="#000"/>`;
    sign = `<rect x="${left}" y="${y}" width="${w}" height="${h}" fill="${color}"/><rect x="${right}" y="${y}" width="${w}" height="${h}" fill="${color}"/>`;
  } else {
    const box = Math.round(7 * u);
    const stroke = 2 * u;
    const near = size - box + stroke / 2;
    const far = size - stroke / 2;
    const pad = Math.max(1, Math.round(u));
    cut = `<rect x="${size - box - pad}" y="${size - box - pad}" width="${size}" height="${size}" fill="#000"/>`;
    sign = `<path stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" d="M${near} ${near}L${far} ${far}M${far} ${near}L${near} ${far}"/>`;
  }
  return svg(
    size,
    `<mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="${size}" height="${size}"><rect width="${size}" height="${size}" fill="#fff"/>${cut}</mask><g mask="url(#m)">${inner}</g>${sign}`,
  );
}

function trayIcon(size, theme, status) {
  const active = status === "normal";
  const colors =
    theme === "light"
      ? active
        ? COLORS.light
        : COLORS.inactiveLight
      : active
        ? COLORS.brand
        : COLORS.inactive;
  const sign = theme === "light" ? "#1C2430" : "#FFFFFF";
  return withStatus(size, colorMark(markFor(size), size, size, colors), status, sign);
}

const trayTemplate = (size, status) =>
  withStatus(size, monoMark(markFor(size), size, snap(size, 16 / 18), "#000"), status, "#000");

const titleFont = loadFont("GasoekOne-Regular.ttf");

function loadFont(file) {
  const ttf = fs.readFileSync(path.join(BRAND_DIR, "fonts", file));
  return opentype.parse(ttf.buffer.slice(ttf.byteOffset, ttf.byteOffset + ttf.byteLength));
}

/** Shapes of the logo with the "Sharely" title. */
function lockupShapes() {
  const height = 160;
  const width = (MARK_WIDTH / MARK_HEIGHT) * height;
  const { body, overlap } = placeMark(large, height, width / 2, height / 2);
  const fontSize = 165;
  const capHeight = (titleFont.tables.os2.sCapHeight / titleFont.unitsPerEm) * fontSize;
  const baseline = height / 2 + capHeight / 2;
  // Kerning pairs such as "ly" are listed under the Latin script only.
  const text = titleFont.getPath("Sharely", width + 30, baseline, fontSize, {
    kerning: true,
    script: "latn",
  });
  const box = text.getBoundingBox();
  const right = Math.ceil(box.x2);
  return {
    viewBox: `0 0 ${right} ${Math.ceil(Math.max(height, box.y2))}`,
    body,
    overlap,
    title: text.toPathData(2),
    gradient: { x1: Math.floor(box.x1), y1: 0, x2: right, y2: height },
  };
}

/** Logo with the title, filled with a diagonal gradient. */
function lockup([from, to]) {
  const { viewBox, body, overlap, title, gradient } = lockupShapes();
  const direction = Object.entries(gradient).map(([name, value]) => `${name}="${value}"`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" role="img" aria-label="Sharely"><linearGradient id="title" gradientUnits="userSpaceOnUse" ${direction.join(" ")}><stop stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient><path fill="${large.body.fill}" d="${body}"/><path fill="${large.overlap.fill}" d="${overlap}"/><path fill="url(#title)" d="${title}"/></svg>`;
}

/** The same shapes as a module, for components that draw the logo in theme colours. */
export function buildLogoPaths() {
  const { viewBox, body, overlap, title, gradient } = lockupShapes();
  const direction = Object.entries(gradient).map(([name, value]) => `${name}: ${value}`);
  return `// Generated by \`pnpm --filter @sharely/brand icons\`. Edit scripts/build.mjs, not this file.

/** The two shapes of \`logo-mark.svg\`. */
export const logoPaths = {
  viewBox: "0 0 1024 1024",
  body: "${large.body.d}",
  overlap:
    "${large.overlap.d}",
} as const;

/** The shapes of \`icons/logo-lockup.svg\`: the logo with the product name. */
export const lockupPaths = {
  viewBox: "${viewBox}",
  body: "${body}",
  overlap:
    "${overlap}",
  title:
    "${title}",
  /** Direction of the gradient that fills the title. */
  gradient: { ${direction.join(", ")} },
} as const;
`;
}

export function build() {
  const files = new Map();
  const png = (source, size, options) => encodePng(renderPixels(source, size), options);
  const ico = (sizes, make) => encodeIco(sizes.map((s) => renderPixels(make(s), s)));
  const addSvg = (name, content) => files.set(name, Buffer.from(`${content}\n`));

  addSvg("logo-lockup.svg", lockup(TITLE_ON_LIGHT));
  addSvg("logo-lockup-on-dark.svg", lockup(TITLE_ON_DARK));
  addSvg("logo-mono-black.svg", svg(1024, monoMark(large, 1024, MARK_HEIGHT, "#000")));
  addSvg("logo-mono-white.svg", svg(1024, monoMark(large, 1024, MARK_HEIGHT, "#FFF")));
  addSvg("android-foreground.svg", svg(108, colorMark(large, 108, 52)));
  addSvg("android-monochrome.svg", svg(108, monoMark(large, 108, 52, "#000")));
  addSvg("android-notification.svg", svg(24, monoMark(small, 24, 22, "#FFF")));
  addSvg("favicon.svg", svg(32, colorMark(small, 32, 32)));

  files.set("app-icon.png", png(appIcon(1024), 1024));
  // Tauri recommends the 32px layer first.
  files.set("app-icon.ico", ico([32, 16, 20, 24, 40, 48, 64, 256], appIcon));
  files.set(
    "app-icon.icns",
    encodeIcns((s) => renderPixels(macIcon(s), s)),
  );
  files.set(
    "favicon.ico",
    ico([16, 32, 48], (s) => svg(s, colorMark(markFor(s), s, s))),
  );
  files.set("apple-touch-icon.png", png(fullBleed(180, 0.62), 180, { opaque: true }));
  files.set("pwa-192.png", png(appIcon(192), 192));
  files.set("pwa-512.png", png(appIcon(512), 512));
  files.set("pwa-maskable-512.png", png(fullBleed(512, 0.56), 512, { opaque: true }));

  for (const status of ["normal", "paused", "offline"]) {
    const suffix = status === "normal" ? "" : `-${status}`;
    files.set(
      `tray${suffix}.ico`,
      ico([16, 20, 24, 32], (s) => trayIcon(s, "dark", status)),
    );
    files.set(
      `tray${suffix}-light.ico`,
      ico([16, 20, 24, 32], (s) => trayIcon(s, "light", status)),
    );
    const name =
      status === "normal"
        ? "trayTemplate"
        : `tray${status[0].toUpperCase()}${status.slice(1)}Template`;
    files.set(`${name}.png`, png(trayTemplate(18, status), 18));
    files.set(`${name}@2x.png`, png(trayTemplate(36, status), 36));
  }
  return files;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  fs.mkdirSync(ICONS_DIR, { recursive: true });
  const files = build();
  for (const [name, data] of files) fs.writeFileSync(path.join(ICONS_DIR, name), data);
  fs.writeFileSync(LOGO_PATHS_FILE, buildLogoPaths());
  console.log(`${files.size} files written to ${ICONS_DIR}`);
}
