import type { Limits } from "@sharely/core";
import type { Connections } from "./connections.ts";
import type { SpaceStore } from "./store.ts";

/** What the parts of a space share. */
export interface SpaceContext {
  store: SpaceStore;
  connections: Connections;
  env: Env;
  limits: Limits;
  now: () => number;
  /** Keeps the object awake until the work is done. */
  waitUntil: (work: Promise<unknown>) => void;
  /** Makes sure that the cleanup runs at this time, or up to an hour later. */
  wakeAt: (time: number) => void;
  /** The same for pushes, but to the moment. */
  pushAt: (time: number) => void;
}
