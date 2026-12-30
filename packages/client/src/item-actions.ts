import {
  CHUNK_BYTES,
  DEFAULT_LIMITS,
  err,
  expiryOf,
  INLINE_CIPHERTEXT_BYTES,
  isExpired,
  ok,
  type Result,
  type Targets,
} from "@sharely/core";
import { createFile } from "@sharely/crypto";
import type { FileSource } from "@sharely/platform";
import {
  type Bytes,
  createId,
  decodeContent,
  encodeContent,
  fromUtf8,
  type ItemContent,
  toUtf8,
} from "@sharely/protocol";
import type { Outbox } from "./outbox.ts";
import { type ClientPorts, type StorageFailure, storageFailure } from "./ports.ts";
import type { ItemRecord, ItemState } from "./records.ts";
import type { Store } from "./store.ts";
import type { Transaction } from "./transaction.ts";
import { asDownload, type Downloads } from "./transfer/downloads.ts";
import { readParts, textSource } from "./transfer/local-text.ts";
import type { Uploads } from "./transfer/uploads.ts";

export interface SendOptions {
  /** All devices unless it names some. */
  targets?: Targets;
  /** Name of the app where it was copied. */
  sourceApp?: string;
}

export interface SendFileOptions extends SendOptions {
  /** Small picture as a base64url WebP or JPEG. Too large ones are left out. */
  preview?: string;
}

export type SendError = StorageFailure | "too-large" | "invalid";
export type ItemActionError =
  | StorageFailure
  /** The item is gone, or its state changed in the meantime. */
  | "not-possible"
  | "too-large";

const PREVIEW_LENGTH = 500;
/** Nonce and tag. */
const SEAL_BYTES = 28;
const fits = (content: ItemContent) =>
  encodeContent(content).length + SEAL_BYTES <= INLINE_CIPHERTEXT_BYTES;

/** The beginning of a text, without cutting a character in half. */
const beginningOf = (text: string) => text.slice(0, PREVIEW_LENGTH).replace(/[\ud800-\udbff]$/, "");

const hasTransfer = (state: ItemState): state is Extract<ItemState, { phase: string }> =>
  "phase" in state;

export interface ItemParts {
  ports: ClientPorts;
  store: Store;
  outbox: Outbox;
  uploads: Uploads;
  downloads: Downloads;
  onRemoved: (item: ItemRecord) => void;
}

/** What a person can do with items. Everything is saved first and works without a connection. */
export class ItemActions {
  readonly #parts: ItemParts;

  constructor(parts: ItemParts) {
    this.#parts = parts;
  }

  /** Returns the ID of the item once it is saved. */
  sendText(text: string, options: SendOptions = {}): Promise<Result<string, SendError>> {
    const source = sourceOf(options);
    const content = { kind: "text", text, source } as const;
    if (fits(content)) return this.#send(content, options);
    const bytes = toUtf8(text);
    if (bytes.length > DEFAULT_LIMITS.fileBytes) return Promise.resolve(err("too-large"));
    const file = createFile(bytes.length);
    const long = { kind: "text", file, preview: beginningOf(text), source } as const;
    return this.#send(long, options, { text: bytes });
  }

  async sendLink(
    url: string,
    options: SendOptions & { title?: string } = {},
  ): Promise<Result<string, SendError>> {
    const content = { kind: "link", url, title: options.title, source: sourceOf(options) } as const;
    // The other devices refuse what this refuses.
    if (!decodeContent(encodeContent(content)).ok) return err("invalid");
    return fits(content) ? this.#send(content, options) : err("too-large");
  }

  async sendFile(
    file: FileSource,
    options: SendFileOptions = {},
  ): Promise<Result<string, SendError>> {
    if (file.size > DEFAULT_LIMITS.fileBytes) return err("too-large");
    const { name, mime, size } = file;
    const base = { name, mime, file: createFile(size), source: sourceOf(options) };
    const { preview } = options;
    const image: ItemContent = { kind: "image", ...base, preview };
    const plain: ItemContent = { ...image, preview: undefined };
    const isImage = mime.startsWith("image/");
    const content = !isImage ? ({ kind: "file", ...base } as const) : fits(image) ? image : plain;
    if (!decodeContent(encodeContent(content)).ok) return err("invalid");
    return this.#send(content, options, { file });
  }

  async #send(
    content: ItemContent,
    { targets = "all" }: SendOptions,
    large?: { text: Bytes } | { file: FileSource },
  ): Promise<Result<string, StorageFailure>> {
    const { ports, store, outbox, uploads } = this.#parts;
    const now = ports.clock.now();
    const itemId = createId(now);
    const blobId = large ? createId(now) : null;
    const file = large && "file" in large ? large.file : null;
    const saved = await store.commit((transaction) => {
      transaction.addItem({
        itemId,
        direction: "sent",
        senderId: store.state.deviceId,
        targets: targets === "all" ? "all" : [...targets],
        createdAt: now,
        expiresAt: expiryOf({ createdAt: now, blobId }),
        savedAt: now,
        isPinned: false,
        blobId,
        local: file && { ref: file.ref, modifiedAt: file.modifiedAt },
        state: large ? { step: "uploading", phase: "waiting", transferred: 0 } : { step: "queued" },
        content,
      });
      if (!large) transaction.enqueue({ type: "put", itemId });
      if (large && "text" in large) putLongText(transaction, itemId, large.text);
    });
    if (!saved.ok) return err(storageFailure(saved.error));
    if (large) uploads.start(itemId, file ?? undefined);
    else void outbox.pump();
    return ok(itemId);
  }

  /** Changes an item. `change` returns null when its state does not allow that. */
  async #change(
    itemId: string,
    change: (item: ItemRecord, transaction: Transaction) => ItemRecord | null,
  ): Promise<Result<void, ItemActionError>> {
    let isPossible = false;
    const saved = await this.#parts.store.commit((transaction) => {
      const item = transaction.item(itemId);
      const changed = item && change(item, transaction);
      if (!changed) return;
      isPossible = true;
      transaction.putItem(changed);
    });
    if (!saved.ok) return err(storageFailure(saved.error));
    return isPossible ? ok(undefined) : err("not-possible");
  }

  /** Deletes the item from every device. Cancels its transfer. */
  async remove(itemId: string): Promise<Result<void, ItemActionError>> {
    const { store, outbox, ports } = this.#parts;
    let removed: ItemRecord | null = null;
    const saved = await store.commit((transaction) => {
      const item = transaction.item(itemId);
      if (!item) return;
      removed = item;
      transaction.removeItem(item);
      // An item in the queue may have reached the relay without an answer.
      const isUnknownToRelay =
        item.state.step === "uploading" || isExpired(item, ports.clock.now());
      if (!isUnknownToRelay) transaction.enqueue({ type: "delete", itemId });
    });
    if (!saved.ok) return err(storageFailure(saved.error));
    if (!removed) return err("not-possible");
    this.#parts.onRemoved(removed);
    void outbox.pump();
    return ok(undefined);
  }

  /** Keeps the item on this device, whatever the retention time is. */
  setPinned(itemId: string, isPinned: boolean) {
    return this.#change(itemId, (item) => ({ ...item, isPinned }));
  }

  async pause(itemId: string): Promise<Result<void, ItemActionError>> {
    const paused = await this.#change(itemId, (item) =>
      hasTransfer(item.state) ? { ...item, state: { ...item.state, phase: "paused" } } : null,
    );
    this.#parts.uploads.stop(itemId);
    this.#parts.downloads.stop(itemId);
    return paused;
  }

  async resume(itemId: string): Promise<Result<void, ItemActionError>> {
    const resumed = await this.#change(itemId, (item) =>
      hasTransfer(item.state) && item.state.phase === "paused"
        ? { ...item, state: { ...item.state, phase: "waiting" } }
        : null,
    );
    this.#startTransfer(itemId);
    return resumed;
  }

  #startTransfer(itemId: string) {
    // Each looks at the state of the item, so only the right one starts.
    this.#parts.uploads.start(itemId);
    this.#parts.downloads.start(itemId);
  }

  /** Gets a file that waits for the person. */
  async download(itemId: string): Promise<Result<void, ItemActionError>> {
    const started = await this.#change(itemId, (item) =>
      item.state.step === "offered" ? asDownload(item) : null,
    );
    this.#startTransfer(itemId);
    return started;
  }

  /** Tries a failed item again. `file` replaces one that cannot be opened any more. */
  async retry(itemId: string, file?: FileSource): Promise<Result<void, ItemActionError>> {
    const { ports, store, uploads, outbox } = this.#parts;
    const now = ports.clock.now();
    const item = store.state.items.get(itemId);
    if (item?.state.step !== "failed") return err("not-possible");
    if (item.direction === "received") {
      const isPossible = !isExpired(item, now);
      const retried = await this.#change(itemId, (current) =>
        isPossible && current.state.step === "failed" ? asDownload(current) : null,
      );
      this.#startTransfer(itemId);
      return retried;
    }
    const isFile = item.content.kind === "file" || item.content.kind === "image";
    const source = isFile ? (file ?? (await this.#reopen(item))) : null;
    if (isFile && !source) return err("not-possible");
    if (source && source.size > DEFAULT_LIMITS.fileBytes) return err("too-large");

    const retried = await this.#change(itemId, (current, transaction) => {
      if (current.state.step !== "failed") return null;
      const isLarge = "file" in current.content;
      const next: ItemRecord = isLarge
        ? uploads.restart(current, source)
        : { ...current, state: { step: "queued" } };
      if (!isLarge) transaction.enqueue({ type: "put", itemId });
      // The relay only takes what is new enough.
      const { blobId } = next;
      return { ...next, createdAt: now, expiresAt: expiryOf({ createdAt: now, blobId }) };
    });
    if (retried.ok) uploads.start(itemId, source ?? undefined);
    void outbox.pump();
    return retried;
  }

  async #reopen({ local }: ItemRecord): Promise<FileSource | null> {
    if (!local?.ref) return null;
    const opened = await this.#parts.ports.files.open(local.ref);
    return opened.ok ? opened.value : null;
  }

  /** All of a text, also when the item shows only its beginning. */
  async readText(itemId: string): Promise<Result<string, ItemActionError>> {
    const { store } = this.#parts;
    const { content, state } = store.state.items.get(itemId) ?? {};
    if (content?.kind !== "text" || !state) return err("not-possible");
    if ("text" in content) return ok(content.text);
    const bytes = await readParts(textSource(store, itemId, content.file.size));
    const text = bytes && fromUtf8(bytes);
    return text === null ? err("not-possible") : ok(text);
  }
}

const sourceOf = ({ sourceApp }: SendOptions) =>
  sourceApp === undefined ? undefined : { app: sourceApp };

function putLongText(transaction: Transaction, itemId: string, bytes: Bytes) {
  for (let index = 0; index * CHUNK_BYTES < bytes.length; index++) {
    const part = bytes.slice(index * CHUNK_BYTES, (index + 1) * CHUNK_BYTES);
    transaction.putText(itemId, index, part);
  }
}
