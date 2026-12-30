import { CHUNK_BYTES } from "@sharely/core";
import { sealForInbox } from "@sharely/crypto/seal";
import { createId, type InboxTokenResponse } from "@sharely/protocol";
import { INBOX_TOKENS } from "../config.ts";
import { fail, type Outcome } from "../outcome.ts";
import { randomToken, sha256 } from "../security/hash.ts";
import type { SpaceContext } from "./context.ts";
import type { SpaceFiles } from "./files.ts";
import { inboxFileName, readUpTo } from "./inbox-content.ts";
import type { SpaceItems } from "./items.ts";

const SEALED_ERRORS = {
  empty: "INVALID_MESSAGE",
  "too-large": "FILE_TOO_LARGE",
  "invalid-key": "INBOX_OFF",
} as const;

/** Content from the iPhone shortcut. The only place where the relay sees what someone shares. */
export class SpaceInbox {
  readonly #space: SpaceContext;
  readonly #files: SpaceFiles;
  readonly #items: SpaceItems;

  constructor(space: SpaceContext, files: SpaceFiles, items: SpaceItems) {
    this.#space = space;
    this.#files = files;
    this.#items = items;
  }

  /** The token names its space, so that `POST /v1/inbox` needs no ID in its address. */
  async createToken(spaceId: string, createdBy: string): Promise<Outcome<InboxTokenResponse>> {
    const { store, now } = this.#space;
    const secret = randomToken();
    const hash = await sha256(secret);
    if (store.current().roster.inbox === null) return fail("INBOX_OFF");
    if (store.inboxTokens().length >= INBOX_TOKENS) return fail("QUOTA_EXCEEDED");
    const tokenId = createId(now());
    store.addInboxToken({ tokenId, hash, createdBy, createdAt: now() });
    return { ok: true, value: { tokenId, token: `${spaceId}.${secret}` } };
  }

  async receive(
    secret: string,
    mime: string,
    body: ReadableStream<Uint8Array>,
  ): Promise<Outcome<{ itemId: string }>> {
    const { store, now, limits } = this.#space;
    const hash = await sha256(secret);
    if (store.inboxTokenOwner(hash) === null) return fail("UNAUTHORIZED");
    if (store.current().roster.inbox === null) return fail("INBOX_OFF");
    const bytes = await readUpTo(body, CHUNK_BYTES);
    if (bytes === null) return fail("FILE_TOO_LARGE");

    const spaceId = String(store.getState("space_id"));
    // Read again: the devices may have changed the key while the content was coming in.
    const inbox = store.current().roster.inbox;
    const owner = store.inboxTokenOwner(hash);
    if (inbox === null || owner === null) return fail("INBOX_OFF");
    const createdAt = now();
    const sealed = await sealForInbox(
      {
        spaceId,
        inboxKey: inbox.publicKey,
        itemId: createId(createdAt),
        blobId: createId(createdAt),
        createdAt,
        limits,
      },
      { mime, name: inboxFileName(mime, createdAt), bytes },
    );
    if (!sealed.ok) return fail(SEALED_ERRORS[sealed.error]);
    const { item, chunk } = sealed.value;
    if (chunk && item.blobId) {
      const stored = await this.#files.storeSealed(spaceId, item.blobId, bytes.length, chunk);
      if (!stored.ok) return stored;
    }
    this.#items.putSealed(item, owner);
    return { ok: true, value: { itemId: item.itemId } };
  }
}
