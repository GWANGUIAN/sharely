import {
  err,
  INLINE_CIPHERTEXT_BYTES,
  type ItemHeader,
  isExpired,
  ok,
  type Result,
} from "@sharely/core";
import {
  canonicalBytes,
  decodeContent,
  type EncryptedItem,
  encodeContent,
  fromBase64Url,
  type ItemContent,
  itemBytes,
  toBase64Url,
  type UnknownContent,
} from "@sharely/protocol";
import {
  type DecryptError,
  decrypt,
  deriveBytes,
  encrypt,
  type RandomBytes,
  randomBytes,
} from "./primitives.ts";
import type { SpaceKey } from "./space-key.ts";

export const itemKey = (key: SpaceKey, itemId: string) =>
  deriveBytes(key.secret, canonicalBytes("item-key", key.spaceId, key.epoch, itemId));

/** Everything but `epoch`, which comes from the key. */
export type NewItem = Omit<ItemHeader, "epoch">;

export async function sealItem(
  key: SpaceKey,
  item: NewItem,
  content: ItemContent,
  random: RandomBytes = randomBytes,
): Promise<Result<EncryptedItem, "too-large">> {
  const { itemId, senderId, targets, createdAt, expiresAt, blobId } = item;
  const header = { itemId, senderId, targets, epoch: key.epoch, createdAt, expiresAt, blobId };
  const ciphertext = await encrypt(
    await itemKey(key, itemId),
    encodeContent(content),
    itemBytes(key.spaceId, header),
    random,
  );
  if (ciphertext.length > INLINE_CIPHERTEXT_BYTES) return err("too-large");
  return ok({
    ...header,
    targets: targets === "all" ? "all" : [...targets],
    ciphertext: toBase64Url(ciphertext),
  });
}

export type OpenItemError = DecryptError | "expired" | "wrong-epoch" | "invalid-content";

export async function openItem(
  key: SpaceKey,
  item: EncryptedItem,
  now: number,
): Promise<Result<ItemContent | UnknownContent, OpenItemError>> {
  if (item.epoch !== key.epoch) return err("wrong-epoch");
  if (isExpired(item, now)) return err("expired");
  const ciphertext = fromBase64Url(item.ciphertext);
  if (ciphertext === null) return err("decrypt-failed");
  const plaintext = await decrypt(
    await itemKey(key, item.itemId),
    ciphertext,
    itemBytes(key.spaceId, item),
  );
  return plaintext.ok ? decodeContent(plaintext.value) : plaintext;
}
