const MIN_MS = 1_000;
const MAX_MS = 60_000;

/**
 * Wait before reconnect number `attempt` (0-based): a random point between
 * 1 second and a limit that doubles each time, up to 60 seconds.
 */
export function reconnectDelay(attempt: number, random: () => number): number {
  const limit = Math.min(MAX_MS, MIN_MS * 2 ** (attempt + 1));
  return MIN_MS + random() * (limit - MIN_MS);
}
