import {
  CHUNK_BYTES,
  DEFAULT_LIMITS,
  err,
  expiryOf,
  INLINE_CIPHERTEXT_BYTES,
  type Limits,
  ok,
  type Result,
} from "@sharely/core";
import {
  type Bytes,
  encodeContent,
  type FileReference,
  fromUtf8,
  type InboxItem,
  type ItemContent,
  inboxItemBytes,
  toBase64Url,
} from "@sharely/protocol";
import { ECDH, importPublicKey } from "./device-keys.ts";
import { createFile, sealChunk } from "./file.ts";
import { hpkeSeal } from "./hpke.ts";
import { type RandomBytes, randomBytes } from "./primitives.ts";

// The entry point "@sharely/crypto/seal", for the relay. It must only ever encrypt.

/** Sender key (65) and tag (16). */
const SEAL_BYTES = 65 + 16;
const PREVIEW_CHARACTERS = 200;

export interface InboxTarget {
  spaceId: string;
  /** `inbox.publicKey` of the current roster. */
  inboxKey: string;
  itemId: string;
  /** Used only if the content does not fit in the item. */
  blobId: string;
  createdAt: number;
  limits?: Limits;
}

export interface ReceivedContent {
  /** The `Content-Type` of the request. */
  mime: string;
  /** The shortcut sends no name, so the relay makes one up. Not used for text. */
  name: string;
  bytes: Bytes;
}

export interface SealedForInbox {
  item: InboxItem;
  /** The only chunk of the file `item.blobId`, or null when everything is in the item. */
  chunk: Bytes | null;
}

export type SealError = "empty" | "too-large" | "invalid-key";

/** Encrypts what the shortcut sent. Only devices of the space can open the result. */
export async function sealForInbox(
  target: InboxTarget,
  content: ReceivedContent,
  random: RandomBytes = randomBytes,
  ephemeral?: CryptoKeyPair,
): Promise<Result<SealedForInbox, SealError>> {
  const { bytes } = content;
  if (bytes.length === 0) return err("empty");
  if (bytes.length > CHUNK_BYTES) return err("too-large");
  const key = await importPublicKey(ECDH, target.inboxKey);
  if (!key.ok) return key;

  const seal = async (plaintext: Bytes, blobId: string | null): Promise<InboxItem> => {
    const { spaceId, inboxKey, itemId, createdAt, limits = DEFAULT_LIMITS } = target;
    const expiresAt = expiryOf({ createdAt, blobId }, limits);
    const header = { itemId, inboxKey, createdAt, expiresAt, blobId };
    const info = inboxItemBytes(spaceId, header);
    return {
      ...header,
      sealed: toBase64Url(await hpkeSeal(key.value, plaintext, { info, ephemeral })),
    };
  };

  const text = textOf(content);
  if (text !== null) {
    const plaintext = encodeContent({ kind: "text", text });
    if (plaintext.length + SEAL_BYTES <= INLINE_CIPHERTEXT_BYTES) {
      return ok({ item: await seal(plaintext, null), chunk: null });
    }
  }
  const file = createFile(bytes.length, random);
  const chunk = await sealChunk(file, target.blobId, 0, bytes, random);
  // The size was checked above, so only a bug can get here.
  if (!chunk.ok) throw new Error(`cannot seal a chunk: ${chunk.error}`);
  const plaintext = encodeContent(describe(content, text, file));
  return ok({ item: await seal(plaintext, target.blobId), chunk: chunk.value });
}

/** Null when the content is not text, or claims to be but is not UTF-8. */
function textOf({ mime, bytes }: ReceivedContent): string | null {
  return /^text\/plain\s*(;|$)/i.test(mime) ? fromUtf8(bytes) : null;
}

function describe(content: ReceivedContent, text: string | null, file: FileReference): ItemContent {
  if (text !== null) {
    // By character, so that an emoji is not cut in half.
    const preview = [...text.slice(0, 2 * PREVIEW_CHARACTERS)].slice(0, PREVIEW_CHARACTERS);
    return { kind: "text", file, preview: preview.join("") };
  }
  const { mime, name } = content;
  return { kind: /^image\//i.test(mime) ? "image" : "file", name, mime, file };
}
