import { err, type Inbox, ok, type Result, type Roster } from "@sharely/core";
import {
  type DeviceKeys,
  openInboxItem,
  openItem,
  openSpaceKey,
  type SpaceKey,
  sealSpaceKey,
} from "@sharely/crypto";
import type {
  EncryptedItem,
  InboxItem,
  ItemContent,
  KeyEnvelope,
  UnknownContent,
} from "@sharely/protocol";
import type * as z from "zod/mini";
import type { epochRecord } from "./records.ts";

/** One space key and everything that it opens. */
export interface Epoch extends z.infer<typeof epochRecord> {
  key: SpaceKey;
}

/** Keeps `key` for this device: in the database it is only ever sealed. */
export async function createEpoch(
  key: SpaceKey,
  { keyCheck, inbox }: Roster,
  self: { deviceId: string; agreeKey: string },
): Promise<Result<Epoch, "invalid-key">> {
  const envelope = await sealSpaceKey(key, self.deviceId, self.agreeKey);
  if (!envelope.ok) return envelope;
  const inboxes = inbox ? [inbox] : [];
  return ok({ key, keyCheck, envelope: envelope.value, inboxes, replacedAt: null });
}

/** Takes the space key that another device sealed for this one. */
export async function openEpoch(
  envelope: KeyEnvelope,
  { spaceId, keyCheck, inbox }: Roster,
  keys: DeviceKeys,
): Promise<Result<Epoch, "unusable">> {
  const key = await openSpaceKey(spaceId, envelope, keys.agree, keyCheck);
  if (!key.ok) return err("unusable");
  const inboxes = inbox ? [inbox] : [];
  return ok({ key: key.value, keyCheck, envelope, inboxes, replacedAt: null });
}

/** The shortcut can be turned on and off without a new space key. */
export function withInbox(epoch: Epoch, inbox: Inbox | null): Epoch {
  if (!inbox || epoch.inboxes.some(({ publicKey }) => publicKey === inbox.publicKey)) return epoch;
  return { ...epoch, inboxes: [...epoch.inboxes, inbox] };
}

export type OpenedItem = Result<ItemContent | UnknownContent, string>;

/** Finds the key that an item needs, also if it is an old one. */
export async function openWith(
  epochs: ReadonlyMap<number, Epoch>,
  item: EncryptedItem | InboxItem,
  now: number,
): Promise<OpenedItem> {
  if (!("inboxKey" in item)) {
    const epoch = epochs.get(item.epoch);
    return epoch ? openItem(epoch.key, item, now) : err("no-key");
  }
  for (const { key, inboxes } of epochs.values()) {
    const inbox = inboxes.find(({ publicKey }) => publicKey === item.inboxKey);
    if (inbox) return openInboxItem(key, inbox, item, now);
  }
  return err("no-key");
}
