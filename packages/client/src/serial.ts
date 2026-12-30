export type Serial = <Value>(work: () => Promise<Value>) => Promise<Value>;

/** Runs one piece of work after the other, in the order in which they were given. */
export function createSerial(): Serial {
  let last: Promise<unknown> = Promise.resolve();
  return (work) => {
    const result = last.then(work);
    // Whoever asked for the work handles its failure. The next one starts either way.
    last = result.catch(() => undefined);
    return result;
  };
}
