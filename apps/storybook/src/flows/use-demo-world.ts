import { createObservable, type Observable } from "@sharely/client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { createDemoWorld, type DemoWorld, type DemoWorldOptions } from "./demo-world.ts";

declare global {
  interface Window {
    /** Set by the stage. The device frames inside it find each other here. */
    demoWorld?: Observable<DemoWorld | null> | undefined;
  }
}

export const useValue = <Value>({ subscribe, get }: Observable<Value>): Value =>
  useSyncExternalStore(subscribe, get);

/** Null until every device is ready. A new `round` starts over. */
export function useNewWorld(options: DemoWorldOptions, round = 0): DemoWorld | null {
  const [world] = useState(() => createObservable<DemoWorld | null>(null));
  const key = JSON.stringify(options);
  useEffect(() => {
    let isCurrent = true;
    window.demoWorld = world;
    const { locale, scene, members, relayPort }: DemoWorldOptions = JSON.parse(key);
    const created = createDemoWorld({ locale, scene, members, relayPort });
    void created.then((ready) => isCurrent && world.set(ready));
    return () => {
      isCurrent = false;
      world.set(null);
      void created.then(({ close }) => close());
    };
  }, [world, key, round]);
  return useValue(world);
}

/** The world of the stage around this frame. */
export const sharedWorld = () => (window.parent === window ? undefined : window.parent.demoWorld);

/** For the steps of a story. */
export async function demoWorld(): Promise<DemoWorld> {
  const holder = window.demoWorld;
  if (!holder) throw new Error("The story did not create its world");
  const ready = holder.get();
  if (ready) return ready;
  return new Promise((resolve) => {
    const stop = holder.subscribe(() => {
      const created = holder.get();
      if (!created) return;
      stop();
      resolve(created);
    });
  });
}
