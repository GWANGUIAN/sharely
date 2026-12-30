// Writes v1.json. Run with `pnpm --filter @sharely/crypto vectors`; see README.md.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { Device, Roster } from "@sharely/core";
import {
  authBytes,
  type Bytes,
  canonicalBytes,
  chunkBytes,
  encodeContent,
  encodeSecret,
  inboxItemBytes,
  itemBytes,
  rosterBytes,
  toBase64Url,
  toUtf8,
} from "@sharely/protocol";
import {
  type DeviceKeys,
  ECDH,
  type ExportedDeviceKeys,
  exportDeviceKeys,
  generateDeviceKeys,
  importDeviceKeys,
  importPublicKey,
  sign,
  verifySignature,
} from "../src/device-keys.ts";
import { sealChunk } from "../src/file.ts";
import { hpkeSeal } from "../src/hpke.ts";
import { createInbox } from "../src/inbox.ts";
import { itemKey, sealItem } from "../src/item.ts";
import { encodePairingLink } from "../src/pairing/link.ts";
import { picturesOf } from "../src/pairing/pictures.ts";
import { codeTranscript, commitmentTo, qrKeys, qrTranscript } from "../src/pairing/transcript.ts";
import { encrypt, hmac, sha256 } from "../src/primitives.ts";
import { recoverySecrets } from "../src/recovery.ts";
import { sealForInbox } from "../src/seal.ts";
import { keyCheckOf, sealSpaceKey } from "../src/space-key.ts";
import { unwrap, uuid } from "../src/test-kit.ts";

const FILE = new URL("./v1.json", import.meta.url);
const old = existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : {};

/** `length` bytes counting up from `start`: easy to recognise as made up. */
const counting = (start: number, length = 32): Bytes =>
  Uint8Array.from({ length }, (_, index) => (start + index) & 0xff);
const fixed = (start: number) => (length: number) => counting(start, length);
const text = (bytes: Uint8Array) => toBase64Url(bytes);

async function party(role: string, name: string, end: number, kind: Device["kind"]) {
  const exported: ExportedDeviceKeys =
    old.parties?.[role]?.keys ??
    (await exportDeviceKeys(await generateDeviceKeys({ extractable: true })));
  const keys = unwrap(await importDeviceKeys(exported, { extractable: true }));
  const { signKey, agreeKey } = exported;
  const device: Device = { deviceId: uuid(end), name, kind, signKey, agreeKey };
  return { exported, keys, device };
}

/** Keeps the old signature while it is still valid, because ECDSA gives a new one every time. */
async function stableSignature(keys: DeviceKeys, signKey: string, data: Bytes, before: unknown) {
  if (typeof before === "string" && (await verifySignature(signKey, before, data))) return before;
  return sign(keys, data);
}

const host = await party("host", "컴퓨터 🖥️", 1, "windows");
const guest = await party("guest", "phone", 2, "android");
const inboxOwner = await party("inbox", "inbox", 5, "windows");
const recovery = await party("recovery", "recovery", 3, "windows");
const ephemeral = await party("ephemeral", "ephemeral", 4, "windows");

const spaceId = uuid(100);
const spaceKey = { spaceId, epoch: 1, secret: counting(0) };
const keyCheck = await keyCheckOf(spaceKey);

const header = {
  itemId: uuid(200),
  senderId: host.device.deviceId,
  targets: "all" as const,
  createdAt: 1_798_588_800_000,
  expiresAt: 1_799_193_600_000,
  blobId: null,
};
const file = { key: text(counting(64)), size: 5, chunks: 1 };
const blobId = uuid(300);

async function itemVector(
  name: string,
  nonceStart: number,
  item: Parameters<typeof sealItem>[1],
  content: Parameters<typeof sealItem>[2],
) {
  const sealed = unwrap(await sealItem(spaceKey, item, content, fixed(nonceStart)));
  return {
    name,
    item: sealed,
    nonce: text(counting(nonceStart, 12)),
    itemKey: text(await itemKey(spaceKey, item.itemId)),
    additionalData: text(itemBytes(spaceId, sealed)),
    plaintext: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      encodeContent(content),
    ),
  };
}

const items = [
  await itemVector("text to all", 1, header, { kind: "text", text: '안녕하세요 👋\n"quoted"' }),
  await itemVector(
    "link to one device",
    2,
    { ...header, itemId: uuid(201), targets: [guest.device.deviceId] },
    { kind: "link", url: "https://example.com/?a=1&b=2", source: { app: "Browser" } },
  ),
  await itemVector(
    "file to two devices",
    3,
    {
      ...header,
      itemId: uuid(202),
      targets: [guest.device.deviceId, uuid(9)],
      blobId,
    },
    { kind: "file", name: "메모.txt", mime: "text/plain", file },
  ),
  await itemVector(
    "text of a later version",
    4,
    { ...header, itemId: uuid(203) },
    // A kind that version 1 does not know. It must open and be shown as "update needed".
    { kind: "drawing" } as never,
  ),
];

const [sample] = items as [(typeof items)[0]];
const invalidItems = [
  { name: "changed ciphertext", change: { ciphertext: `B${sample.item.ciphertext.slice(1)}` } },
  { name: "changed tag", change: { ciphertext: `${sample.item.ciphertext.slice(0, -4)}AAAA` } },
  { name: "shortened", change: { ciphertext: sample.item.ciphertext.slice(0, 40) } },
  { name: "other sender", change: { senderId: guest.device.deviceId } },
  { name: "other targets", change: { targets: [guest.device.deviceId] } },
  { name: "later expiry", change: { expiresAt: header.expiresAt + 1 } },
  { name: "other ID", change: { itemId: uuid(999) } },
  { name: "added file", change: { blobId } },
].map(({ name, change }) => ({ name, item: { ...sample.item, ...change } }));

const chunk = unwrap(await sealChunk(file, blobId, 0, toUtf8("hello"), fixed(5)));

const envelope = unwrap(
  await sealSpaceKey(spaceKey, guest.device.deviceId, guest.device.agreeKey, ephemeral.keys.agree),
);

async function rosterVector(roster: Roster, signer: typeof host, before: unknown) {
  const body = toUtf8(JSON.stringify(roster));
  const signature = await stableSignature(
    signer.keys,
    signer.device.signKey,
    rosterBytes(body),
    before,
  );
  return {
    roster,
    signed: { body: text(body), signature },
    signedBytes: text(rosterBytes(body)),
    hash: text(await sha256(rosterBytes(body))),
  };
}

const inbox = await createInbox(spaceKey, fixed(7), inboxOwner.keys.agree);

const firstRoster = await rosterVector(
  {
    spaceId,
    revision: 1,
    previous: null,
    epoch: 1,
    keyCheck,
    devices: [host.device],
    recovery: null,
    inbox: null,
    signerId: host.device.deviceId,
  },
  host,
  old.rosters?.[0]?.signed.signature,
);
const secondRoster = await rosterVector(
  {
    ...firstRoster.roster,
    revision: 2,
    previous: firstRoster.hash,
    devices: [host.device, guest.device],
    recovery: { signKey: recovery.device.signKey, agreeKey: recovery.device.agreeKey },
    inbox,
  },
  host,
  old.rosters?.[1]?.signed.signature,
);

const inboxTarget = {
  spaceId,
  inboxKey: inbox.publicKey,
  itemId: uuid(500),
  blobId: uuid(501),
  createdAt: header.createdAt,
};
/** Gives the file key, then the nonce of its chunk. */
const fileRandom = (length: number) => counting(length === 32 ? 32 : 8, length);

async function inboxVector(name: string, mime: string, fileName: string, bytes: Bytes) {
  const content = { mime, name: fileName, bytes };
  const agree = ephemeral.keys.agree;
  const sealed = unwrap(await sealForInbox(inboxTarget, content, fileRandom, agree));
  return {
    name,
    content: { mime, name: fileName, bytes: text(bytes) },
    info: text(inboxItemBytes(spaceId, sealed.item)),
    item: sealed.item,
    chunk: sealed.chunk && text(sealed.chunk),
  };
}
const inboxItems = [
  await inboxVector("text", "text/plain", "unused", toUtf8("단축어에서 보냄 📱")),
  await inboxVector("image", "image/png", "사진.png", counting(0, 20)),
];

const auth = {
  audience: "relay.sharely.stream",
  spaceId,
  deviceId: host.device.deviceId,
  challenge: text(counting(96)),
};
const authentication = {
  ...auth,
  signedBytes: text(authBytes(auth)),
  signature: await stableSignature(
    host.keys,
    host.device.signKey,
    authBytes(auth),
    old.auth?.signature,
  ),
};

const pairingId = uuid(400);
const guestAgreeKey = unwrap(await importPublicKey(ECDH, guest.device.agreeKey));
const welcome = encodeSecret({ roster: secondRoster.signed, spaceKey: text(spaceKey.secret) });

const qrSecret = counting(128);
const qr = await qrKeys(pairingId, qrSecret);
const qrSeen = await qrTranscript(pairingId, guest.device);

const commitment = await commitmentTo(pairingId, guest.device, text(counting(160)));
const seen = {
  pairingId,
  commitment,
  host: host.device,
  hostNonce: text(counting(192)),
  guest: guest.device,
  guestNonce: text(counting(160)),
};
const codeSeen = await codeTranscript(seen);

const recoveryCode = "SRCV-ABCD-EFGH-JKMN-PQRS-TUVW-XYZ2-3456";
const secrets = unwrap(await recoverySecrets(recoveryCode));
const bundle = encodeSecret({
  signPrivate: recovery.exported.signPrivate,
  agreePrivate: recovery.exported.agreePrivate,
  roster: secondRoster.signed,
});

const vectors = {
  description: "Made-up keys and contents. See README.md.",
  parties: Object.fromEntries(
    Object.entries({ host, guest, recovery, ephemeral, inbox: inboxOwner }).map(
      ([role, { device, exported }]) => [role, { device, keys: exported }],
    ),
  ),
  canonicalBytes: {
    purpose: "example",
    fields: ["é", 258, ["a", ["b"]], []],
    bytes: text(canonicalBytes("example", "é", 258, ["a", ["b"]], [])),
  },
  spaceKey: { spaceId, epoch: 1, secret: text(spaceKey.secret), keyCheck },
  items,
  invalidItems,
  file: {
    reference: file,
    blobId,
    index: 0,
    nonce: text(counting(5, 12)),
    plaintext: "hello",
    ciphertext: text(chunk),
    additionalData: [
      { index: 0, isLast: true, bytes: text(chunkBytes(blobId, 0, true)) },
      { index: 0, isLast: false, bytes: text(chunkBytes(blobId, 0, false)) },
      { index: 62, isLast: true, bytes: text(chunkBytes(blobId, 62, true)) },
    ],
  },
  keyEnvelope: { recipient: "guest", ephemeral: "ephemeral", envelope },
  rosters: [firstRoster, secondRoster],
  inbox: {
    ephemeral: "ephemeral",
    wrapNonce: text(counting(7, 12)),
    fileKey: text(fileRandom(32)),
    chunkNonce: text(fileRandom(12)),
    items: inboxItems,
  },
  auth: authentication,
  pairing: {
    pairingId,
    qr: {
      secret: text(qrSecret),
      link: encodePairingLink({ pairingId, secret: qrSecret }),
      transcript: text(qrSeen),
      joinKey: text(qr.join),
      mac: text(await hmac(qr.join, qrSeen)),
      welcomePsk: text(qr.welcome.key),
      welcomePskId: text(qr.welcome.id),
      welcome: text(
        await hpkeSeal(guestAgreeKey, welcome, {
          info: qrSeen,
          psk: qr.welcome,
          ephemeral: ephemeral.keys.agree,
        }),
      ),
    },
    code: {
      guestNonce: seen.guestNonce,
      hostNonce: seen.hostNonce,
      commitment,
      transcript: text(codeSeen),
      pictures: await picturesOf(codeSeen),
      welcome: text(
        await hpkeSeal(guestAgreeKey, welcome, {
          info: codeSeen,
          ephemeral: ephemeral.keys.agree,
        }),
      ),
    },
  },
  recovery: {
    code: recoveryCode,
    lookup: secrets.lookup,
    wrapKey: text(secrets.wrapKey),
    bundle: text(
      await encrypt(secrets.wrapKey, bundle, canonicalBytes("recovery-bundle"), fixed(6)),
    ),
  },
};

writeFileSync(FILE, `${JSON.stringify(vectors, null, 2)}\n`);
