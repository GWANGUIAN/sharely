import type { ClockPort, Unsubscribe } from "@sharely/platform";
import { reconnectDelay } from "../reconnect-delay.ts";

/** How one try to finish a transfer ended. */
export type Pass =
  /** It is complete, or failed for good. The state of the item says which. */
  { next: "nothing" } | { next: "again"; waitMs?: number | undefined; hasProgress: boolean };

export interface RunnerOptions {
  clock: ClockPort;
  random: () => number;
  isReady: () => boolean;
  /** Whether the item still wants to be transferred. The answer comes from its one state. */
  isWanted: (itemId: string) => boolean;
  /** Goes on where the last try stopped. */
  run: (itemId: string, signal: AbortSignal) => Promise<Pass>;
  onError: (error: unknown) => void;
}

interface Job {
  controller: AbortController | null;
  cancelRetry: Unsubscribe | null;
  attempt: number;
}

/** Tries transfers until they are finished. It knows nothing about files. */
export class TransferRunner {
  readonly #options: RunnerOptions;
  readonly #jobs = new Map<string, Job>();

  constructor(options: RunnerOptions) {
    this.#options = options;
  }

  /** Does nothing when it runs already, or without a connection. `resume` starts it then. */
  start(itemId: string) {
    const { isReady, isWanted } = this.#options;
    if (!isWanted(itemId)) return;
    const job = this.#jobs.get(itemId) ?? { controller: null, cancelRetry: null, attempt: 0 };
    this.#jobs.set(itemId, job);
    if (job.controller || !isReady()) return;
    job.cancelRetry?.();
    job.cancelRetry = null;
    void this.#try(itemId, job);
  }

  async #try(itemId: string, job: Job) {
    const { run, isWanted, isReady, clock, random, onError } = this.#options;
    const controller = new AbortController();
    job.controller = controller;
    const pass = await run(itemId, controller.signal).catch((error: unknown): Pass => {
      onError(error);
      return { next: "again", hasProgress: false };
    });
    job.controller = null;
    if (!isWanted(itemId)) {
      if (this.#jobs.get(itemId) === job) this.#jobs.delete(itemId);
      return;
    }
    // Paused and resumed again before the old try noticed, or the old connection was dead.
    if (controller.signal.aborted) return this.start(itemId);
    if (pass.next === "nothing" || !isReady()) return;
    if (pass.hasProgress) job.attempt = 0;
    const delay = Math.max(pass.waitMs ?? 0, reconnectDelay(job.attempt, random));
    job.attempt += 1;
    job.cancelRetry = clock.schedule(delay, () => this.start(itemId));
  }

  /** Call it after the state of the item has changed, so that it does not start again. */
  stop(itemId: string) {
    const job = this.#jobs.get(itemId);
    job?.cancelRetry?.();
    job?.controller?.abort();
    if (!job?.controller) this.#jobs.delete(itemId);
  }

  /** The requests that are under way will never get an answer. */
  abortAll() {
    for (const { controller } of this.#jobs.values()) controller?.abort();
  }

  /** There is a connection again: nothing has to wait any longer. */
  resume(itemIds: Iterable<string>) {
    for (const itemId of itemIds) this.start(itemId);
  }

  close() {
    for (const itemId of [...this.#jobs.keys()]) this.stop(itemId);
  }
}
