import { concatBytes, fromBase64Url, toBase64Url, toUtf8 } from "@sharely/protocol";
import { expect, it } from "vitest";
import { encryptForBrowser } from "../src/push/web-push-encryption.ts";

const bytes = (text: string) => fromBase64Url(text) ?? new Uint8Array();

it("gives the result of the example in RFC 8291, appendix A", async () => {
  const publicKey =
    "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8";
  const point = bytes(publicKey);
  const curve = { name: "ECDH", namedCurve: "P-256" } as const;
  // The fixed start of a PKCS #8 file for a P-256 key that only holds the private number.
  const prefix = "MEECAQAwEwYHKoZIzj0CAQYIKoZIzj0DAQcEJzAlAgEBBCA";
  const secret = bytes("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw");
  const file = concatBytes(
    Uint8Array.from(atob(prefix.padEnd(48, "=")), (character) => character.charCodeAt(0)),
    secret,
  );
  const keys = {
    publicKey: await crypto.subtle.importKey("raw", point, curve, true, []),
    privateKey: await crypto.subtle.importKey("pkcs8", file, curve, false, ["deriveBits"]),
  };
  const browser = {
    p256dh:
      "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
    auth: "BTBZMqHH6r4Tts7J_aSIgg",
  };
  const plaintext = toUtf8("When I grow up, I want to be a watermelon");
  const salt = bytes("DGv6ra1nlYgDCS1FRnbzlw");
  const sealed = await encryptForBrowser(plaintext, browser, { salt, keys });
  expect(sealed && toBase64Url(sealed)).toBe(
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
  );
});

it("refuses a key that is not on the curve", async () => {
  const browser = {
    p256dh: toBase64Url(new Uint8Array(65).fill(4)),
    auth: toBase64Url(new Uint8Array(16)),
  };
  expect(await encryptForBrowser(toUtf8("{}"), browser)).toBeNull();
});
