import { CHUNK_BYTES, isExpired, ok, type Result } from "@sharely/core";
import { openChunk } from "@sharely/crypto";
import type { FileError, FileSink } from "@sharely/platform";
import type { FileReference, ItemContent, UnknownContent } from "@sharely/protocol";
import type { Connection } from "../connection.ts";
import type { ClientPorts } from "../ports.ts";
import type { ItemFailure, ItemRecord, ItemState } from "../records.ts";
import type { HttpError, RelayHttp } from "../relay-http.ts";
import type { Store } from "../store.ts";
import { ChunkSlots, eachChunk } from "./chunks.ts";
import { textSink } from "./local-text.ts";
import { type Pass, TransferRunner } from "./runner.ts";
import { CHUNK_MS, fileOf } from "./uploads.ts";

const DISK_FAILURE: Record<FileError, ItemFailure> = {
  full: "disk-full",
  denied: "file-denied",
  missing: "file-missing",
};

const NEW_DOWNLOAD = { step: "downloading", phase: "waiting", transferred: 0, done: [] } as const;

type Downloading = Extract<ItemState, { step: "downloading" }>;
type Problem = { failed: ItemFailure } | { http: HttpError };

export class Downloads {
  readonly #ports: ClientPorts;
  readonly #store: Store;
  readonly #http: RelayHttp;
  readonly #onReceived: (itemId: string) => void;
  readonly #slots = new ChunkSlots();
  readonly #runner: TransferRunner;

  constructor(
    ports: ClientPorts,
    store: Store,
    http: RelayHttp,
    connection: Connection,
    onReceived: (itemId: string) => void,
  ) {
    this.#ports = ports;
    this.#store = store;
    this.#http = http;
    this.#onReceived = onReceived;
    this.#runner = new TransferRunner({
      clock: ports.clock,
      random: ports.random,
      isReady: () => connection.isReady,
      isWanted: (itemId) => this.#wanted(itemId) !== null,
      run: (itemId, signal) => this.#pass(itemId, signal),
      onError: (error) => ports.onProblem({ kind: "unexpected", error }),
    });
  }

  #wanted(itemId: string): (ItemRecord & { state: Downloading }) | null {
    const item = this.#store.state.items.get(itemId);
    if (item?.state.step !== "downloading" || item.state.phase === "paused") return null;
    return { ...item, state: item.state };
  }

  /** Text always comes on its own, however long it is. Large files wait for the person. */
  firstState(content: ItemContent | UnknownContent): ItemState {
    if (!("file" in content)) return { step: "received" };
    const { autoDownloadBytes } = this.#store.state.settings;
    const limit = content.kind === "text" ? CHUNK_BYTES : 0;
    const isSmall = content.file.size <= Math.max(limit, autoDownloadBytes);
    return isSmall ? { ...NEW_DOWNLOAD, done: [] } : { step: "offered" };
  }

  start(itemId: string) {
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

  /** The item is gone. A finished file belongs to the person and stays. */
  forget({ itemId, state, local }: ItemRecord) {
    this.#runner.stop(itemId);
    if (state.step === "downloading" && local?.ref) void this.#discard(local.ref);
  }

  async #discard(ref: string) {
    const sink = await this.#ports.files.resume(ref);
    if (sink.ok) await sink.value.discard();
  }

  /** Continues the unfinished file, or starts one. Its name comes from another device. */
  async #openSink(
    item: ItemRecord & { state: Downloading },
    size: number,
  ): Promise<Result<{ sink: FileSink; done: readonly number[] } | "finished", FileError>> {
    const { itemId, content, local, state } = item;
    const { files } = this.#ports;
    if (content.kind === "text") {
      return ok({ sink: textSink(this.#store, itemId), done: state.done });
    }
    if (local?.ref) {
      const sink = await files.resume(local.ref);
      if (sink.ok) return ok({ sink: sink.value, done: state.done });
      if (sink.error !== "missing") return sink;
      // The app may have ended after it finished the file and before it could note that.
      const finished = await files.open(local.ref);
      if (finished.ok && finished.value.size === size) {
        return ok("finished");
      }
    }
    const { name, mime } = "name" in content ? content : { name: "file", mime: "" };
    const created = await files.create({ name, mime, size });
    if (!created.ok) return created;
    const sink = created.value;
    const saved = await this.#store.update(itemId, (current) =>
      current.state.step === "downloading"
        ? {
            ...current,
            local: { ref: sink.ref, modifiedAt: null },
            state: { ...current.state, transferred: 0, done: [] },
          }
        : null,
    );
    if (saved.ok && this.#wanted(itemId)?.local?.ref === sink.ref) {
      return ok({ sink, done: [] });
    }
    await sink.discard();
    return { ok: false, error: saved.ok ? "missing" : "full" };
  }

  async #pass(itemId: string, signal: AbortSignal): Promise<Pass> {
    const item = this.#wanted(itemId);
    const file = item && fileOf(item);
    if (!item || !file || !item.blobId) return { next: "nothing" };
    if (isExpired(item, this.#ports.clock.now())) return this.#fail(itemId, "expired");
    const opened = await this.#openSink(item, file.size);
    if (!opened.ok) return this.#fail(itemId, DISK_FAILURE[opened.error]);
    if (opened.value === "finished") return this.#finish(itemId);
    const { sink, done } = opened.value;

    const { blobId } = item;
    const isDone = new Set(done);
    const missing = Array.from({ length: file.chunks }, (_, index) => index).filter(
      (index) => !isDone.has(index),
    );
    await this.#showPhase(itemId, "running");
    let hasProgress = false;
    const problem = await eachChunk<Problem>(missing, this.#slots, signal, async (index) => {
      const failed = await this.#fetchChunk(sink, file, blobId, index, signal);
      if (failed) return failed;
      hasProgress = true;
      return this.#noteChunk(itemId, file, index);
    });
    if (problem) return this.#handle(itemId, problem, hasProgress);
    if (signal.aborted) return { next: "again", hasProgress };
    const finished = await sink.finish();
    if (!finished.ok) return this.#fail(itemId, DISK_FAILURE[finished.error]);
    return this.#finish(itemId);
  }

  async #fetchChunk(
    sink: FileSink,
    file: FileReference,
    blobId: string,
    index: number,
    signal: AbortSignal,
  ): Promise<Problem | null> {
    const spaceId = this.#store.state.roster.roster.spaceId;
    const path = `/v1/spaces/${spaceId}/blobs/${blobId}/${index}`;
    const sealed = await this.#http.request({ method: "GET", path, signal }, CHUNK_MS);
    if (!sealed.ok) return { http: sealed.error };
    const plain = await openChunk(file, blobId, index, sealed.value);
    if (!plain.ok) return { failed: "damaged" };
    if (signal.aborted) return { http: { code: "ABORTED" } };
    const written = await sink.write(index * CHUNK_BYTES, plain.value);
    return written.ok ? null : { failed: DISK_FAILURE[written.error] };
  }

  /** Saved after each chunk, so that a restart loads only the rest. */
  async #noteChunk(itemId: string, file: FileReference, index: number): Promise<Problem | null> {
    const saved = await this.#store.update(itemId, (item) => {
      if (item.state.step !== "downloading") return null;
      const done = [...item.state.done, index];
      const last = file.chunks - 1;
      const transferred = done.reduce(
        (sum, each) => sum + (each === last ? file.size - last * CHUNK_BYTES : CHUNK_BYTES),
        0,
      );
      return { ...item, state: { ...item.state, transferred, done } };
    });
    return saved.ok ? null : { failed: "disk-full" };
  }

  #showPhase(itemId: string, phase: "running" | "waiting") {
    return this.#store.commit((transaction) => {
      const item = transaction.item(itemId);
      if (item?.state.step !== "downloading" || item.state.phase === "paused") return;
      transaction.showItem({ ...item, state: { ...item.state, phase } });
    });
  }

  async #handle(itemId: string, problem: Problem, hasProgress: boolean): Promise<Pass> {
    if ("failed" in problem) return this.#fail(itemId, problem.failed);
    const { code, retryAfterMs } = problem.http;
    if (code === "BLOB_NOT_FOUND") return this.#fail(itemId, "expired");
    if (code !== "ABORTED") await this.#showPhase(itemId, "waiting");
    return { next: "again", waitMs: retryAfterMs, hasProgress };
  }

  async #fail(itemId: string, reason: ItemFailure): Promise<Pass> {
    let ref: string | null = null;
    await this.#store.update(itemId, (item) => {
      if (item.state.step !== "downloading") return null;
      ref = item.local?.ref ?? null;
      return { ...item, local: null, state: { step: "failed", reason } };
    });
    if (ref) await this.#discard(ref);
    return { next: "nothing" };
  }

  async #finish(itemId: string): Promise<Pass> {
    const saved = await this.#store.commit((transaction) => {
      const item = transaction.item(itemId);
      if (item?.state.step !== "downloading") return;
      transaction.putItem({ ...item, state: { step: "received" } });
      transaction.putAck(itemId);
    });
    if (!saved.ok) {
      this.#ports.onProblem({ kind: "storage-failed", error: saved.error });
      return { next: "again", hasProgress: false };
    }
    if (this.#store.state.acks.has(itemId)) this.#onReceived(itemId);
    return { next: "nothing" };
  }
}

/** For a file that was offered, or that failed. */
export const asDownload = (item: ItemRecord): ItemRecord => ({
  ...item,
  local: null,
  state: { ...NEW_DOWNLOAD, done: [] },
});
