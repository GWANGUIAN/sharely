import { expect, test } from "vitest";
import { type VisitorSigns, visitorOf } from "../src/visitor.ts";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15";
const MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const signs = (userAgent: string, more: Partial<VisitorSigns> = {}) => ({
  userAgent,
  touchPoints: 5,
  isStandalone: false,
  ...more,
});
const safari = (version: string) =>
  `${IPHONE} (KHTML, like Gecko) Version/${version} Mobile/15E148 Safari/604.1`;

test("runs only from the Home Screen of an iPhone or iPad", () => {
  const standalone = { isStandalone: true };
  // Without a browser around it, iOS leaves out "Version" and "Safari".
  const app = `${IPHONE} (KHTML, like Gecko) Mobile/15E148`;
  expect(visitorOf(signs(app, standalone))).toEqual({ kind: "app", device: "iPhone" });
  expect(visitorOf(signs(MAC, standalone))).toEqual({ kind: "app", device: "iPad" });
  const mac = signs(MAC, { ...standalone, touchPoints: 0 });
  expect(visitorOf(mac)).toEqual({ kind: "computer" });
});

test("explains the way of the Safari that asks", () => {
  expect(visitorOf(signs(safari("27.3")))).toEqual({ kind: "install", browser: "page-menu" });
  expect(visitorOf(signs(safari("26.0")))).toEqual({ kind: "install", browser: "more-button" });
  expect(visitorOf(signs(safari("17.0")))).toEqual({ kind: "install", browser: "share-button" });
  const ipad = signs(`${MAC} Version/27.0 Safari/605.1.15`);
  expect(visitorOf(ipad)).toEqual({ kind: "install", browser: "share-button" });
});

test.each([
  `${IPHONE} (KHTML, like Gecko) CriOS/143.0 Mobile/15E148 Safari/604.1`,
  `${safari("26.0")} NAVER(inapp; search; 2000; 12.14.1)`,
  `${IPHONE} (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 11.2.0`,
  `${IPHONE} (KHTML, like Gecko) Mobile/15E148 Instagram 400.0`,
])("sends other browsers to Safari: %s", (userAgent) => {
  expect(visitorOf(signs(userAgent))).toEqual({ kind: "install", browser: "not-safari" });
});
