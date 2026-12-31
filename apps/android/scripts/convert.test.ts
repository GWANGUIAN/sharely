import { deflateSync } from "node:zlib";
import { expect, test } from "vitest";
import { toAndroidText, toVectorDrawable, woffToTtf } from "./convert.ts";

test("texts keep their meaning in strings.xml", () => {
  expect(toAndroidText('It\'s 100% <new> & "good"', [])).toBe(
    'It\\\'s 100% &lt;new> &amp; \\"good\\"',
  );
  expect(toAndroidText("{percent}% of {name}", ["name", "percent"])).toBe("%2$s%% of %1$s");
});

test("icons keep their colours, holes and opacity", () => {
  const svg =
    '<svg viewBox="0 0 24 24"><path fill="#FFF" fill-rule="evenodd" d="M1 1Z"/><path fill="#39AFFF" fill-opacity="0.55" d="M2 2Z"/></svg>';
  const drawable = toVectorDrawable(svg, 24);
  expect(drawable).toContain(
    'android:fillColor="#FFFFFF" android:fillType="evenOdd" android:pathData="M1 1Z"',
  );
  expect(drawable).toContain('android:fillAlpha="0.55" android:pathData="M2 2Z"');
  expect(() => toVectorDrawable('<svg viewBox="0 0 1 1"><rect/></svg>', 1)).toThrow();
});

test("fonts are unpacked table by table", () => {
  const data = Buffer.from("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaab");
  const packed = deflateSync(data);
  const woff = Buffer.alloc(44 + 20 + packed.length);
  woff.write("wOFF", 0, "latin1");
  woff.writeUInt32BE(0x00010000, 4);
  woff.writeUInt16BE(1, 12);
  woff.write("cmap", 44, "latin1");
  [64, packed.length, data.length, 7].forEach((value, index) => {
    woff.writeUInt32BE(value, 48 + index * 4);
  });
  packed.copy(woff, 64);
  const ttf = woffToTtf(woff);
  expect(ttf.readUInt32BE(0)).toBe(0x00010000);
  expect(ttf.toString("latin1", 12, 16)).toBe("cmap");
  expect([16, 20, 24].map((at) => ttf.readUInt32BE(at))).toEqual([7, 28, data.length]);
  expect(ttf.subarray(28, 28 + data.length)).toEqual(data);
  expect(ttf.length % 4).toBe(0);
});
