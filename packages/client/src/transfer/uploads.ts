import { CHUNK_BYTES, err, isExpired, type Result } from "@sharely/core";
import { createFile, sealChunk } from "@sharely/crypto";
import type { FileSource } from "@sharely/platform";
import { type Bytes, blobResponse, createId, type FileReference } from "@sharely/protocol";
import type { Connection } from "../connection.ts";
import type { ClientPorts } from "../ports.ts";
import type { ItemFailure, ItemRecord } from "../records.ts";
import type { HttpError, RelayHttp } from "../relay-http.ts";
import type { Store } from "../store.ts";
import { ChunkSlots, eachChunk } from "./chunks.ts";
import { textSource } from "./local-text.ts";
import { type Pass, TransferRunner } from "./runner.ts";

/** Enough for 8 MiB at 0.25 Mbit/s. */
export const CHUNK_MS = 5 * 60 * 1000;

const FAILURE: Partial<Record<HttpError["code"], ItemFailure>> = {
  FILE_TOO_LARGE: "too-large",
  QUOTA_EXCEEDED: "relay-full",
  INVALID_MESSAGE: "refused",
};

type Problem = { failed: ItemFailure } | { http: HttpError };

/** Content that travels as a file. */
export const fileOf = ({ content }: ItemRecord): FileReference | null =>
  "file" in content ? content.file : null;

export class Uploads {
  readonly #ports: ClientPorts;
  readonly #store: Store;
  readonly #http: RelayHttp;
  readonly #onUploaded: () => void;
  readonly #slots = new ChunkSlots();
  readonly #runner: TransferRunner;
  /** Files as they were picked. Some systems do not let an app open them again. */
  readonly #sources = new Map<string, FileSource>();

  constructor(
    ports: ClientPorts,
    store: Store,
    http: RelayHttp,
    connection: Connection,
    onUploaded: () => void,
  ) {
    this.#ports = ports;
    this.#store = store;
    this.#http = http;
    this.#onUploaded = onUploaded;
    this.#runner = new TransferRunner({
      clock: ports.clock,
      random: ports.random,
      isReady: () => connection.isReady,
      isWanted: (itemId) => this.#wanted(itemId) !== null,
      run: (itemId, signal) => this.#pass(itemId, signal),
      onError: (error) => ports.onProblem({ kind: "unexpected", error }),
    });
  }

  #wanted(itemId: string): ItemRecord | null {
    const item = this.#store.state.items.get(itemId);
    return item?.state.step === "uploading" && item.state.phase !== "paused" ? item : null;
  }

  start(itemId: string, source?: FileSource) {
    if (source) this.#sources.set(itemId, source);
    this.#runner.start(itemId);
  }

  stop(itemId: string) {
    this.#runner.stop(itemId);
  }

  resumeAll() {
    this.#runner.resume(this.#store.state.items.keys());
  }

  abortRequests() {
    this.#runner.abortAll();
  }

  close() {
    this.#runner.close();
  }

  /** The item is gone. Its half upload would only take up space on the relay. */
  forget({ itemId, state, blobId }: ItemRecord) {
    this.#runner.stop(itemId);
    this.#sources.delete(itemId);
    if (state.step === "uploading") this.#discard(blobId);
  }

  /** If this does not work, the relay deletes the parts after a day. */
  #discard(blobId: string | null) {
    if (blobId) void this.#http.request({ method: "DELETE", path: this.#path(blobId) });
  }

  #path = (blobId = "") =>
    `/v1/spaces/${this.#store.state.roster.roster.spaceId}/blobs${blobId && `/${blobId}`}`;

  /** The file, if it is still the one that the person sent. */
  async #open(item: ItemRecord): Promise<FileSource | ItemFailure> {
    const { itemId, content, local } = item;
    const file = fileOf(item);
    if (content.kind === "text") return textSource(this.#store, itemId, file?.size ?? 0);
    let source = this.#sources.get(itemId) ?? null;
    if (local?.ref) {
      // Also when it is at hand: only a fresh look shows whether it has changed.
      const opened = await this.#ports.files.open(local.ref);
      if (!opened.ok) return opened.error === "denied" ? "file-denied" : "file-missing";
      source = opened.value;
    }
    if (!source) return "file-missing";
    const isSame = source.size === file?.size && source.modifiedAt === (local?.modifiedAt ?? null);
    return isSame ? source : "file-changed";
  }

  async #pass(itemId: string, signal: AbortSignal): Promise<Pass> {
    const item = this.#wanted(itemId);
    const file = item && fileOf(item);
    if (!item || !file || !item.blobId) return { next: "nothing" };
    if (isExpired(item, this.#ports.clock.now())) return this.#fail(item, "expired");
    const source = await this.#open(item);
    if (typeof source === "string") return this.#fail(item, source);

    const { blobId } = item;
    const body = JSON.stringify({ blobId, size: file.size });
    const request = { method: "POST", path: this.#path(), body, signal } as const;
    const started = await this.#http.json(request, blobResponse);
    if (!started.ok) return this.#handle(item, { http: started.error }, false);

    const done = new Set(started.value.received);
    const before = done.size;
    await this.#show(itemId, file, done);
    const missing = Array.from({ length: file.chunks }, (_, index) => index).filter(
      (index) => !done.has(index),
    );
    const problem = await eachChunk<Problem>(missing, this.#slots, signal, async (index) => {
      const failed = await this.#sendChunk(source, file, blobId, index, signal);
      if (failed) return failed;
      done.add(index);
      await this.#show(itemId, file, done);
      return null;
    });
    if (problem) return this.#handle(item, problem, done.size > before);
    if (signal.aborted) return { next: "again", hasProgress: true };

    const after = await this.#open(item);
    if (typeof after === "string") return this.#fail(item, after);
    return this.#finish(itemId);
  }

  /** Reads, encrypts and sends one chunk. Nothing of it stays in memory afterwards. */
  async #sendChunk(
    source: FileSource,
    file: FileReference,
    blobId: string,
    index: number,
    signal: AbortSignal,
  ): Promise<Problem | null> {
    const sealed = await readSealed(source, file, blobId, index);
    if (!sealed.ok) return { failed: sealed.error };
    const path = `${this.#path(blobId)}/${index}`;
    const request = { method: "PUT", path, body: sealed.value, signal } as const;
    const sent = await this.#http.request(request, CHUNK_MS);
    return sent.ok ? null : { http: sent.error };
  }

  #show(itemId: string, file: FileReference, done: ReadonlySet<number>) {
    return this.#store.commit((transaction) => {
      const item = transaction.item(itemId);
      if (item?.state.step !== "uploading" || item.state.phase === "paused") return;
      const transferred = Math.min(file.size, done.size * CHUNK_BYTES);
      transaction.showItem({
        ...item,
        state: { step: "uploading", phase: "running", transferred },
      });
    });
  }

  async #handle(item: ItemRecord, problem: Problem, hasProgress: boolean): Promise<Pass> {
    if ("failed" in problem) return this.#fail(item, problem.failed);
    const { code, retryAfterMs } = problem.http;
    if (code === "BLOB_NOT_FOUND") {
      // The relay has thrown the parts away. Under a new ID they can be sent again.
      const blobId = createId(this.#ports.clock.now());
      await this.#store.update(item.itemId, (current) => ({ ...current, blobId }));
      return { next: "again", hasProgress };
    }
    const failure = FAILURE[code];
    if (failure) return this.#fail(item, failure);
    if (code !== "ABORTED") await this.#showWaiting(item.itemId);
    return { next: "again", waitMs: retryAfterMs, hasProgress };
  }

  #showWaiting(itemId: string) {
    return this.#store.commit((transaction) => {
      const item = transaction.item(itemId);
      if (item?.state.step !== "uploading" || item.state.phase === "paused") return;
      transaction.showItem({ ...item, state: { ...item.state, phase: "waiting" } });
    });
  }

  async #fail({ itemId, blobId }: ItemRecord, reason: ItemFailure): Promise<Pass> {
    await this.#store.update(itemId, (item) =>
      item.state.step === "uploading" ? { ...item, state: { step: "failed", reason } } : null,
    );
    this.#discard(blobId);
    return { next: "nothing" };
  }

  /** From here on it is an item like any other, and waits for its turn in the queue. */
  async #finish(itemId: string): Promise<Pass> {
    const saved = await this.#store.commit((transaction) => {
      const item = transaction.item(itemId);
      if (item?.state.step !== "uploading") return;
      transaction.putItem({ ...item, state: { step: "queued" } });
      transaction.enqueue({ type: "put", itemId });
    });
    if (!saved.ok) {
      this.#ports.onProblem({ kind: "storage-failed", error: saved.error });
      return { next: "again", hasProgress: false };
    }
    this.#onUploaded();
    return { next: "nothing" };
  }

  /** Makes a fresh start: new parts under a new ID, for the file as it is now. */
  restart(item: ItemRecord, source: FileSource | null): ItemRecord {
    const createdAt = this.#ports.clock.now();
    const state = { step: "uploading", phase: "waiting", transferred: 0 } as const;
    const restarted = { ...item, blobId: createId(createdAt), state };
    if (!source || !("file" in item.content)) return restarted;
    const { ref, modifiedAt } = source;
    const content = { ...item.content, file: createFile(source.size) };
    return { ...restarted, content, local: { ref, modifiedAt } };
  }
}

/** On its own, so that the plain chunk is free while the sealed one travels. */
async function readSealed(
  source: FileSource,
  file: FileReference,
  blobId: string,
  index: number,
): Promise<Result<Bytes, ItemFailure>> {
  const offset = index * CHUNK_BYTES;
  const plain = await source.read(offset, Math.min(CHUNK_BYTES, file.size - offset));
  if (!plain.ok) return err(plain.error === "denied" ? "file-denied" : "file-missing");
  const sealed = await sealChunk(file, blobId, index, plain.value);
  return sealed.ok ? sealed : err("file-changed");
}
