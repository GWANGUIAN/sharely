import type { Unsubscribe } from "./input.ts";

/** Time comes from outside, so that a test can move it. */
export interface ClockPort {
  /** Milliseconds since 1970. */
  now(): number;
  /** Runs once, unless it is cancelled first. A system that slept runs it late. */
  schedule(ms: number, run: () => void): Unsubscribe;
}

export const systemClock: ClockPort = {
  now: Date.now,
  schedule(ms, run) {
    const timer = setTimeout(run, ms);
    return () => clearTimeout(timer);
  },
};
