type Fields = Record<string, string | number | boolean | null>;

/**
 * The only way to write a log. Never pass anything that a device sent: no bodies, tokens, codes,
 * keys, names or addresses.
 */
export function log(event: string, fields: Fields = {}): void {
  console.log(JSON.stringify({ event, ...fields }));
}

/** Leaves out the message of the error, because it can quote the data that caused it. */
export function logError(event: string, error: unknown, fields: Fields = {}): void {
  const name = error instanceof Error ? error.name : typeof error;
  const frames = error instanceof Error ? (error.stack ?? "").split("\n") : [];
  const stack = frames.filter((line) => /^\s+at /.test(line)).slice(0, 8);
  console.error(JSON.stringify({ event, ...fields, name, stack: stack.join("\n") }));
}
