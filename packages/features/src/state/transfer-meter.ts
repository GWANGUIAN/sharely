interface Sample {
  at: number;
  transferred: number;
}

/** Speeds change, so only the last seconds count. */
const WINDOW_MS = 10_000;
const MIN_MS = 1_000;

/** Works out how long transfers still take, from how far they were a moment ago. */
export class TransferMeter {
  readonly #now: () => number;
  readonly #samples = new Map<string, Sample[]>();

  constructor(now: () => number) {
    this.#now = now;
  }

  /** Null until there is enough to go by. */
  secondsLeft(id: string, transferred: number, size: number): number | null {
    const at = this.#now();
    const before = this.#samples.get(id) ?? [];
    const last = before.at(-1);
    // It went back when it started over.
    const isNew = last !== undefined && transferred < last.transferred;
    const recent = isNew ? [] : before.filter((sample) => at - sample.at <= WINDOW_MS);
    if (last?.transferred !== transferred || recent.length === 0) recent.push({ at, transferred });
    this.#samples.set(id, recent);
    const first = recent[0];
    if (!first || at - first.at < MIN_MS || transferred === first.transferred) return null;
    const perMs = (transferred - first.transferred) / (at - first.at);
    return Math.max(1, Math.ceil(Math.max(0, size - transferred) / perMs / 1000));
  }

  /** Call when it is not moving, so that a pause does not count as slow. */
  forget(id: string) {
    this.#samples.delete(id);
  }
}
