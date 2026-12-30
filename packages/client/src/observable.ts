import type { Unsubscribe } from "@sharely/platform";

/** A value that changes. `get` returns the same object until it does, as React expects. */
export interface Observable<Value> {
  get(): Value;
  subscribe(listener: () => void): Unsubscribe;
}

export interface MutableObservable<Value> extends Observable<Value> {
  set(value: Value): void;
}

export function createObservable<Value>(initial: Value): MutableObservable<Value> {
  const changes = createChanges();
  let current = initial;
  return {
    get: () => current,
    set(value) {
      current = value;
      changes.notify();
    },
    subscribe: changes.subscribe,
  };
}

/** Works the value out only when someone asks for it after a change. */
export function createComputed<Value>(compute: () => Value) {
  const changes = createChanges();
  let cached: { value: Value } | null = null;
  return {
    get() {
      cached ??= { value: compute() };
      return cached.value;
    },
    subscribe: changes.subscribe,
    invalidate() {
      cached = null;
      changes.notify();
    },
  };
}

function createChanges() {
  const listeners = new Set<() => void>();
  return {
    subscribe(listener: () => void): Unsubscribe {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    notify() {
      for (const listener of [...listeners]) listener();
    },
  };
}
