import type { Observable } from "@sharely/client";
import type { ClockPort } from "@sharely/platform";
import { useEffect, useState, useSyncExternalStore } from "react";

export const useValue = <Value>(observable: Observable<Value>): Value =>
  useSyncExternalStore(observable.subscribe, observable.get);

const MINUTE = 60_000;

/** The time, for texts such as "5 minutes ago". */
export function useNow(clock: ClockPort): number {
  const [now, setNow] = useState(clock.now);
  useEffect(() => {
    let cancel: () => void = () => undefined;
    const plan = () => {
      cancel = clock.schedule(MINUTE / 2, () => {
        setNow(clock.now());
        plan();
      });
    };
    plan();
    return () => cancel();
  }, [clock]);
  return now;
}

/** Counts down to a moment. Zero once it has passed, or when there is none. */
export function useSecondsUntil(clock: ClockPort, moment: number | null): number {
  const secondsLeft = () =>
    moment === null ? 0 : Math.max(0, Math.ceil((moment - clock.now()) / 1000));
  const [, setTick] = useState(0);
  useEffect(() => {
    if (moment === null) return;
    let cancel: () => void = () => undefined;
    const plan = () => {
      const left = moment - clock.now();
      if (left <= 0) return;
      cancel = clock.schedule(left % 1000 || 1000, () => {
        setTick((tick) => tick + 1);
        plan();
      });
    };
    plan();
    return () => cancel();
  }, [clock, moment]);
  return secondsLeft();
}
