import { useEffect, useState, useSyncExternalStore } from "react";
import { createWorld, type WorldOptions, type WorldStore } from "./world.ts";

declare global {
  interface Window {
    /** Set by the stage. The device frames inside it find each other here. */
    sharelyWorld?: WorldStore;
  }
}

/** The world of the stage around this frame, or a new one when the device is opened alone. */
export function useWorldStore(options: WorldOptions): WorldStore {
  const [store] = useState(() => {
    const shared = window.parent === window ? undefined : window.parent.sharelyWorld;
    const own = shared ?? createWorld(options);
    window.sharelyWorld = own;
    return own;
  });
  return store;
}

export const useWorld = (store: WorldStore) => useSyncExternalStore(store.subscribe, store.get);

/** Whole seconds until a moment, updated every quarter second. Never below zero. */
export function useSecondsUntil(moment: number | null): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (moment === null) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [moment]);
  return moment === null ? 0 : Math.max(0, Math.ceil((moment - now) / 1000));
}

/** The current time, refreshed twice a minute. For "5 min. ago". */
export function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
