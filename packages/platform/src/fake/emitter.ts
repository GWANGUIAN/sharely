import type { Unsubscribe } from "../input.ts";

export function createEmitter<Event>() {
  const listeners = new Set<(event: Event) => void>();
  return {
    subscribe(listener: (event: Event) => void): Unsubscribe {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    emit(event: Event): void {
      for (const listener of listeners) listener(event);
    },
  };
}
