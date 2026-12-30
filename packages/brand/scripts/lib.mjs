import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { Resvg } from "@resvg/resvg-js";

export const BRAND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const ICONS_DIR = path.join(BRAND_DIR, "icons");

/** Reads the body and overlap paths of a master logo SVG. */
export function readMark(file) {
  const svg = fs.readFileSync(path.join(BRAND_DIR, file), "utf8");
  const pick = (id) => {
    const tag = svg.match(new RegExp(`<path id="${id}"[^>]*>`))?.[0];
    const d = tag?.match(/ d="([^"]+)"/)?.[1];
    const fill = tag?.match(/ fill="([^"]+)"/)?.[1];
    if (!d || !fill) throw new Error(`${file}: path "${id}" not found`);
    return { d, fill };
  };
  return { body: pick("body"), overlap: pick("overlap") };
}

/** Bounds of the mark in its 1024 viewBox. Shared by both master files. */
export const MARK = { left: 112.3, top: 70.2, right: 892.5, bottom: 951.9 };
export const MARK_HEIGHT = MARK.bottom - MARK.top;
export const MARK_WIDTH = MARK.right - MARK.left;

const fmt = (n) => String(Number(n.toFixed(3)));

/** Applies scale and translation to a path made of absolute M, C, H and Z commands. */
export function transformPath(d, scale, dx, dy) {
  return d.replace(/([MCHZ])([^MCHZ]*)/g, (_, command, args) => {
    const values = args.trim()
      ? args
          .trim()
          .split(/[\s,]+/)
          .map(Number)
      : [];
    if (values.some(Number.isNaN)) throw new Error(`Unsupported path data: ${args}`);
    const moved = values.map((v, i) => fmt(v * scale + (command === "H" || i % 2 === 0 ? dx : dy)));
    return command + moved.join(" ");
  });
}

/** Places the mark centred on (cx, cy) with the given height. */
export function placeMark(mark, height, cx, cy) {
  const scale = height / MARK_HEIGHT;
  const dx = cx - ((MARK.left + MARK.right) / 2) * scale;
  const dy = cy - ((MARK.top + MARK.bottom) / 2) * scale;
  return {
    body: transformPath(mark.body.d, scale, dx, dy),
    overlap: transformPath(mark.overlap.d, scale, dx, dy),
  };
}

/** Full RGBA pixels (not premultiplied) of an SVG rendered at `width`. */
export function renderPixels(svg, width) {
  const image = new Resvg(svg, {
    fitTo: { mode: "width", value: width },
    font: { loadSystemFonts: false },
  }).render();
  const data = Buffer.from(image.pixels);
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a === 0 || a === 255) continue;
    for (let c = 0; c < 3; c++) data[i + c] = Math.min(255, Math.round((data[i + c] * 255) / a));
  }
  return { width: image.width, height: image.height, data };
}

function pngChunk(type, body) {
  const out = Buffer.alloc(body.length + 12);
  out.writeUInt32BE(body.length, 0);
  out.write(type, 4, "latin1");
  body.copy(out, 8);
  out.writeUInt32BE(zlib.crc32(out.subarray(4, 8 + body.length)), 8 + body.length);
  return out;
}

/** Encodes RGBA pixels. With `opaque`, writes RGB without an alpha channel. */
export function encodePng({ width, height, data }, { opaque = false } = {}) {
  const channels = opaque ? 3 : 4;
  const stride = width * channels + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = (y * width + x) * 4;
      if (opaque && data[from + 3] !== 255) throw new Error("Opaque PNG has a transparent pixel");
      data.copy(raw, y * stride + 1 + x * channels, from, from + channels);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = opaque ? 2 : 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

/** 32-bit bitmap entry for ICO: bottom-up BGRA followed by a 1-bit mask. */
function encodeIcoBitmap({ width, height, data }) {
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(width, 4);
  header.writeInt32LE(height * 2, 8);
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  const pixels = Buffer.alloc(width * height * 4);
  const maskStride = Math.ceil(width / 32) * 4;
  const mask = Buffer.alloc(maskStride * height);
  for (let y = 0; y < height; y++) {
    const row = height - 1 - y;
    for (let x = 0; x < width; x++) {
      const from = (y * width + x) * 4;
      const to = (row * width + x) * 4;
      pixels[to] = data[from + 2];
      pixels[to + 1] = data[from + 1];
      pixels[to + 2] = data[from];
      pixels[to + 3] = data[from + 3];
      if (data[from + 3] === 0) mask[row * maskStride + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return Buffer.concat([header, pixels, mask]);
}

export function encodeIco(images) {
  const directory = Buffer.alloc(6 + images.length * 16);
  directory.writeUInt16LE(1, 2);
  directory.writeUInt16LE(images.length, 4);
  let offset = directory.length;
  const bodies = images.map((image, i) => {
    const body = image.width >= 256 ? encodePng(image) : encodeIcoBitmap(image);
    const at = 6 + i * 16;
    directory[at] = image.width % 256;
    directory[at + 1] = image.height % 256;
    directory.writeUInt16LE(1, at + 4);
    directory.writeUInt16LE(32, at + 6);
    directory.writeUInt32LE(body.length, at + 8);
    directory.writeUInt32LE(offset, at + 12);
    offset += body.length;
    return body;
  });
  return Buffer.concat([directory, ...bodies]);
}

/** ICNS "ARGB" data. Each channel is stored as literal runs of up to 128 bytes. */
function encodeIcnsArgb({ width, height, data }) {
  const parts = [Buffer.from("ARGB", "latin1")];
  for (const channel of [3, 0, 1, 2]) {
    const plane = Buffer.alloc(width * height);
    for (let i = 0; i < plane.length; i++) plane[i] = data[i * 4 + channel];
    for (let i = 0; i < plane.length; i += 128) {
      const run = plane.subarray(i, i + 128);
      parts.push(Buffer.from([run.length - 1]), run);
    }
  }
  return Buffer.concat(parts);
}

export const ICNS_TYPES = [
  ["ic04", 16],
  ["ic11", 32],
  ["ic05", 32],
  ["ic12", 64],
  ["ic07", 128],
  ["ic13", 256],
  ["ic08", 256],
  ["ic14", 512],
  ["ic09", 512],
  ["ic10", 1024],
];

export function encodeIcns(renderAt) {
  const chunks = ICNS_TYPES.map(([type, size]) => {
    const image = renderAt(size);
    const body = type === "ic04" || type === "ic05" ? encodeIcnsArgb(image) : encodePng(image);
    const header = Buffer.alloc(8);
    header.write(type, 0, "latin1");
    header.writeUInt32BE(body.length + 8, 4);
    return Buffer.concat([header, body]);
  });
  const header = Buffer.alloc(8);
  header.write("icns", 0, "latin1");
  header.writeUInt32BE(8 + chunks.reduce((sum, c) => sum + c.length, 0), 4);
  return Buffer.concat([header, ...chunks]);
}
