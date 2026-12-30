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
/** Timers of at most this distance only model a delay, so nothing has to finish before them. */
const SHORT_MS = 500;
const LONG_TURNS = 8;

/**
 * Lets work that does not use this clock go on, such as encryption, which runs on other threads.
 * There is no way to ask whether it is finished. If it is not, a timer comes first, just as on a
 * slow computer.
 */
async function letWorkGoOn(turns: number) {
  for (let turn = 0; turn < turns; turn++)
    await new Promise<void>((resolve) => setTimeout(resolve));
}

/** A clock that only moves when a test tells it to. */
export function createFakeClock(start = 0): FakeClock {
  let current = start;
  const timers = new Set<Timer>();

  const nextTimer = () => {
    let next: Timer | undefined;
    for (const timer of timers) if (!next || timer.at < next.at) next = timer;
    return next;
  };
  const step = async (until: number): Promise<boolean> => {
    const before = nextTimer();
    await letWorkGoOn(before && before.at - current <= SHORT_MS ? 1 : LONG_TURNS);
    const next = nextTimer(); // The work may have added an earlier one.
    if (!next || next.at > until) return false;
    timers.delete(next);
    current = Math.max(current, next.at);
    next.run();
    return true;
  };

  return {
    now: () => current,
    schedule(ms, run) {
      const timer = { at: current + ms, run };
      timers.add(timer);
      return () => {
        timers.delete(timer);
      };
    },
    async advance(ms) {
      const until = current + ms;
      while (await step(until));
      current = until;
    },
    async runUntil(isDone, limitMs = HOUR) {
      const until = current + limitMs;
      while (!isDone()) {
        if ((await step(until)) || isDone()) continue;
        // Nothing is planned, but work may still be going on.
        await letWorkGoOn(LONG_TURNS * 10);
        if (!isDone() && (nextTimer()?.at ?? Number.POSITIVE_INFINITY) > until) {
          throw new Error(`still not done after ${limitMs} ms`);
        }
      }
    },
  };
}
