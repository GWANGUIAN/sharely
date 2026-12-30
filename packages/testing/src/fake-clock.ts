import type { ClockPort } from "@sharely/platform";

export interface FakeClock extends ClockPort {
  /** Moves the time and runs every timer on the way, in order. */
  advance(ms: number): Promise<void>;
  /** Moves the time from timer to timer until `isDone`. Fails after `limitMs` of fake time. */
  runUntil(isDone: () => boolean, limitMs?: number): Promise<void>;
}

interface Timer {
  at: number;
  run: () => void;
}

const HOUR = 60 * 60 * 1000;
/** Every system that runs these tests has it, but not every one that uses the types. */
declare function setImmediate(run: () => void): void;

let busy = 0;
let isCounting = false;

/** Encryption runs on other threads, and nothing else tells whether it has finished. */
function countEncryption() {
  if (isCounting) return;
  isCounting = true;
  const { subtle } = crypto;
  const original = subtle as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
  const names = ["decrypt", "deriveBits", "digest", "encrypt", "exportKey", "generateKey"];
  for (const name of [...names, "importKey", "sign", "verify"]) {
    const run = original[name]?.bind(subtle);
    if (!run) throw new Error(`there is no ${name}`);
    const counted = async (...args: unknown[]) => {
      busy += 1;
      try {
        return await run(...args);
      } finally {
        busy -= 1;
      }
    };
    Object.defineProperty(subtle, name, { value: counted, configurable: true });
  }
}

/** Waits until nothing goes on any more except for what waits for this clock. */
async function letWorkFinish() {
  do await new Promise<void>((resolve) => setImmediate(resolve));
  while (busy > 0);
}

/** A clock that only moves when a test tells it to. */
export function createFakeClock(start = 0): FakeClock {
  countEncryption();
  let current = start;
  const timers = new Set<Timer>();

  const nextTimer = () => {
    let next: Timer | undefined;
    for (const timer of timers) if (!next || timer.at < next.at) next = timer;
    return next;
  };
  const step = async (until: number, isDone = () => false): Promise<boolean> => {
    await letWorkFinish(); // It may add an earlier timer, or be all that was missing.
    if (isDone()) return false;
    const next = nextTimer();
    if (!next || next.at > until) return false;
    timers.delete(next);
    current = Math.max(current, next.at);
    next.run();
    return true;
  };

  return {
    now: () => current,
    schedule(ms, run) {
      const timer = { at: current + Math.ceil(ms), run }; // Real clocks show whole milliseconds.
      timers.add(timer);
      return () => {
        timers.delete(timer);
      };
    },
    async advance(ms) {
      const until = current + Math.ceil(ms);
      while (await step(until));
      current = until;
    },
    async runUntil(isDone, limitMs = HOUR) {
      const until = current + limitMs;
      while (!isDone()) {
        if ((await step(until, isDone)) || isDone()) continue;
        throw new Error(`still not done after ${limitMs} ms`);
      }
    },
  };
}
