import { type ClockPort, systemClock } from "@sharely/platform";

export interface DemoClock extends ClockPort {
  /** Moves the clock away from the real time, so that items can have an age. */
  setAge(ms: number): void;
}

export function createDemoClock(): DemoClock {
  let age = 0;
  return {
    now: () => systemClock.now() - age,
    schedule: systemClock.schedule,
    setAge(ms) {
      age = ms;
    },
  };
}

/** Waits for a change, however long it takes. */
export const until = <Value>(
  observable: { get(): Value; subscribe(listener: () => void): () => void },
  isDone: (value: Value) => boolean,
): Promise<void> =>
  new Promise((resolve) => {
    let stop: () => void = () => undefined;
    const look = () => {
      if (!isDone(observable.get())) return;
      stop();
      resolve();
    };
    stop = observable.subscribe(look);
    look();
  });
