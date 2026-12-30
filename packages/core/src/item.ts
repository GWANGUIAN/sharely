export type Targets = "all" | readonly string[];

/** What the server can see of an item, apart from the ciphertext. */
export interface ItemHeader {
  /** UUIDv7 made by the sender. The same ID always means the same item. */
  itemId: string;
  senderId: string;
  targets: Targets;
  /** Number of the space key that encrypts the item. */
  epoch: number;
  /** Milliseconds since 1970. */
  createdAt: number;
  expiresAt: number;
  blobId: string | null;
}

/** The sender already has the item, so it is never a target. */
export function isTarget(item: Pick<ItemHeader, "senderId" | "targets">, deviceId: string) {
  if (item.senderId === deviceId) return false;
  return item.targets === "all" || item.targets.includes(deviceId);
}

export function isExpired(item: Pick<ItemHeader, "expiresAt">, now: number): boolean {
  return now >= item.expiresAt;
}
