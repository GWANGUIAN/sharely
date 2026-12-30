import type { Observable } from "@sharely/client";

/** Resolves with the first value for which `pick` returns something. */
export function until<Value, Picked>(
  observable: Observable<Value>,
  pick: (value: Value) => Picked | null | undefined | false,
): Promise<Picked> {
  return new Promise((resolve, reject) => {
    const check = () => {
      try {
        const picked = pick(observable.get());
        if (picked === null || picked === undefined || picked === false) return false;
        resolve(picked);
      } catch (error) {
        reject(error);
      }
      return true;
    };
    if (check()) return;
    const unsubscribe = observable.subscribe(() => {
      if (check()) unsubscribe();
    });
  });
}
