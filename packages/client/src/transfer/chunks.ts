export const PARALLEL_CHUNKS = 3;

/** Shared by all files of one direction, so that memory does not grow with their number. */
export class ChunkSlots {
  #free = PARALLEL_CHUNKS;
  readonly #waiting: (() => void)[] = [];

  async take(): Promise<() => void> {
    if (this.#free > 0) this.#free -= 1;
    else await new Promise<void>((resolve) => this.#waiting.push(resolve));
    let isReleased = false;
    return () => {
      if (isReleased) return;
      isReleased = true;
      const next = this.#waiting.shift();
      if (next) next();
      else this.#free += 1;
    };
  }
}

/**
 * Works through the chunks, a few at a time. After a failure it finishes the ones that it has begun
 * and returns the first failure.
 */
export async function eachChunk<Failure>(
  indexes: readonly number[],
  slots: ChunkSlots,
  signal: AbortSignal,
  work: (index: number) => Promise<Failure | null>,
): Promise<Failure | null> {
  let failure: Failure | null = null;
  let position = 0;
  const worker = async () => {
    for (;;) {
      const release = await slots.take();
      const index = indexes[position];
      if (index === undefined || failure !== null || signal.aborted) return release();
      position += 1;
      const failed = await work(index);
      release();
      failure ??= failed;
    }
  };
  await Promise.all(Array.from({ length: PARALLEL_CHUNKS }, worker));
  return failure;
}
