import { err, type Inbox, isExpired, ok, type Result } from "@sharely/core";
import {
  canonicalBytes,
  decodeContent,
  fromBase64Url,
  type InboxItem,
  type ItemContent,
  inboxItemBytes,
  toBase64Url,
  type UnknownContent,
} from "@sharely/protocol";
import { ECDH, importPublicKey } from "./device-keys.ts";
import { hpkeOpen } from "./hpke.ts";
import {
  type DecryptError,
  decrypt,
  deriveBytes,
  encrypt,
  type RandomBytes,
  randomBytes,
} from "./primitives.ts";
import type { SpaceKey } from "./space-key.ts";

const wrapKeyOf = (key: SpaceKey) =>
  deriveBytes(key.secret, canonicalBytes("inbox-wrap", key.spaceId, key.epoch));

const wrapInfo = (publicKey: string) => canonicalBytes("inbox-private-key", publicKey);

/** Makes the key pair for the iPhone shortcut. Signing it into the roster turns the shortcut on. */
export async function createInbox(
  key: SpaceKey,
  random: RandomBytes = randomBytes,
  pair?: CryptoKeyPair,
): Promise<Inbox> {
  const { publicKey: open, privateKey } =
    pair ?? (await crypto.subtle.generateKey(ECDH, true, ["deriveBits"]));
  const publicKey = toBase64Url(new Uint8Array(await crypto.subtle.exportKey("raw", open)));
  const secret = new Uint8Array(await crypto.subtle.exportKey("pkcs8", privateKey));
  const wrapped = await encrypt(await wrapKeyOf(key), secret, wrapInfo(publicKey), random);
  return { publicKey, wrappedPrivateKey: toBase64Url(wrapped) };
}

async function unwrapInbox(
  key: SpaceKey,
  inbox: Inbox,
): Promise<Result<CryptoKeyPair, DecryptError>> {
  const publicKey = await importPublicKey(ECDH, inbox.publicKey);
  const wrapped = fromBase64Url(inbox.wrappedPrivateKey);
  if (!publicKey.ok || wrapped === null) return err("decrypt-failed");
  const secret = await decrypt(await wrapKeyOf(key), wrapped, wrapInfo(inbox.publicKey));
  if (!secret.ok) return secret;
  try {
    const usages = ["deriveBits"] as const;
    const privateKey = await crypto.subtle.importKey("pkcs8", secret.value, ECDH, false, usages);
    return ok({ privateKey, publicKey: publicKey.value });
  } catch {
    return err("decrypt-failed"); // A device wrapped something that is not a P-256 key.
  }
}

export type OpenInboxItemError =
  | DecryptError
  | "expired"
  /** `inbox` is not the one that the item was sealed for. */
  | "wrong-inbox"
  | "invalid-content";

/**
 * Opens content that came through the relay. `inbox` must come from a verified roster and `key`
 * must be the space key of that roster. The relay saw this content: always show where it came from.
 */
export async function openInboxItem(
  key: SpaceKey,
  inbox: Inbox,
  item: InboxItem,
  now: number,
): Promise<Result<ItemContent | UnknownContent, OpenInboxItemError>> {
  if (item.inboxKey !== inbox.publicKey) return err("wrong-inbox");
  if (isExpired(item, now)) return err("expired");
  const pair = await unwrapInbox(key, inbox);
  if (!pair.ok) return pair;
  const sealed = fromBase64Url(item.sealed);
  if (sealed === null) return err("decrypt-failed");
  const info = inboxItemBytes(key.spaceId, item);
  const plaintext = await hpkeOpen(pair.value, sealed, { info });
  return plaintext.ok ? decodeContent(plaintext.value) : plaintext;
}
