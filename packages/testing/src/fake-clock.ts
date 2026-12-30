export interface FakeClock {
  now(): number;
  advance(ms: number): void;
}

/** A clock that only moves when a test tells it to. */
export function createFakeClock(start = 0): FakeClock {
  let current = start;
  return {
    now: () => current,
    advance(ms) {
      current += ms;
    },
  };
}
