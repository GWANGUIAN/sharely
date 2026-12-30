import { Aes256Gcm, CipherSuite, DhkemP256HkdfSha256, HkdfSha256 } from "@hpke/core";
import { concatBytes, toUtf8 } from "@sharely/protocol";
import { expect, test } from "vitest";
import { ECDH, generateDeviceKeys, importPublicKey } from "./device-keys.ts";
import { hpkeOpen, hpkeSeal } from "./hpke.ts";
import { randomBytes } from "./primitives.ts";
import { errorOf, errorsOfEveryBit, unwrap } from "./test-kit.ts";

const suite = new CipherSuite({
  kem: new DhkemP256HkdfSha256(),
  kdf: new HkdfSha256(),
  aead: new Aes256Gcm(),
});
const info = toUtf8("info");
const plaintext = toUtf8("from one to the other");
const { agree } = await generateDeviceKeys({ extractable: true });
const psk = { key: randomBytes(32), id: toUtf8("id") };

test.each([{ psk: undefined }, { psk }])(
  "matches another implementation of the RFC",
  async (mode) => {
    const extra = mode.psk && { psk: mode.psk };
    const sealed = await hpkeSeal(agree.publicKey, plaintext, { info, psk: mode.psk });
    const recipient = await suite.createRecipientContext({
      recipientKey: agree,
      enc: sealed.slice(0, 65),
      info,
      ...extra,
    });
    expect(new Uint8Array(await recipient.open(sealed.slice(65)))).toEqual(plaintext);

    const sender = await suite.createSenderContext({
      recipientPublicKey: agree.publicKey,
      info,
      ...extra,
    });
    const theirs = concatBytes(
      new Uint8Array(sender.enc),
      new Uint8Array(await sender.seal(plaintext)),
    );
    expect(unwrap(await hpkeOpen(agree, theirs, { info, psk: mode.psk }))).toEqual(plaintext);
  },
);

test("opens only with the same key, info and pre-shared key", async () => {
  const sealed = await hpkeSeal(agree.publicKey, plaintext, { info, psk });
  const other = await generateDeviceKeys({ extractable: false });
  const failures = [
    await hpkeOpen(other.agree, sealed, { info, psk }),
    await hpkeOpen(agree, sealed, { info: toUtf8("other"), psk }),
    await hpkeOpen(agree, sealed, { info }),
    await hpkeOpen(agree, sealed, { info, psk: { ...psk, key: randomBytes(32) } }),
    await hpkeOpen(agree, sealed, { info, psk: { ...psk, id: toUtf8("other") } }),
    await hpkeOpen(agree, sealed.slice(0, 40), { info, psk }),
    await hpkeOpen(agree, sealed.slice(0, 70), { info, psk }),
  ];
  expect(failures.map(errorOf)).toEqual(failures.map(() => "decrypt-failed"));
});

test("fails after a change of any bit, also in the sender's key", async () => {
  const sealed = await hpkeSeal(agree.publicKey, plaintext, { info });
  const errors = await errorsOfEveryBit(sealed, (changed) => hpkeOpen(agree, changed, { info }));
  expect(errors).toEqual(new Set(["decrypt-failed"]));
});

test("refuses public keys that are not points on the curve", async () => {
  const offCurve = new Uint8Array(65);
  offCurve[0] = 4;
  offCurve[64] = 1;
  expect(errorOf(await importPublicKey(ECDH, offCurve))).toBe("invalid-key");
  expect(errorOf(await importPublicKey(ECDH, new Uint8Array(65)))).toBe("invalid-key");
  expect(errorOf(await importPublicKey(ECDH, Uint8Array.of(0)))).toBe("invalid-key");
});
