import type { DeviceView, Item } from "@sharely/client";
import type { Delivery, Entry, Sender } from "../timeline/entry.ts";
import { previewUrl } from "./image-preview.ts";
import type { TransferMeter } from "./transfer-meter.ts";

export interface EntryContext {
  devices: readonly DeviceView[];
  isOnline: boolean;
  /** Devices that were off when the item was sent, by item. */
  absent: ReadonlyMap<string, ReadonlySet<string>>;
  meter: TransferMeter;
}

export function entryOf(item: Item, context: EntryContext): Entry {
  const { itemId, createdAt, isPinned, body, direction, state } = item;
  const isFile = body.kind === "file" || body.kind === "image";
  const isHere = direction === "sent" || state.step === "received";
  return {
    id: itemId,
    kind: body.kind,
    body:
      body.kind === "text"
        ? body.text
        : body.kind === "link"
          ? body.url
          : body.kind === "unknown"
            ? ""
            : body.name,
    title: body.kind === "link" ? body.title : null,
    picture: isFile ? previewUrl(body.preview) : null,
    size: isFile ? body.size : null,
    sender: senderOf(item, context.devices),
    at: createdAt,
    isPinned,
    isAvailable: body.kind !== "unknown" && isHere && (!isFile || body.ref !== null),
    delivery: deliveryOf(item, context),
  };
}

function senderOf({ direction, senderId }: Item, devices: readonly DeviceView[]): Sender {
  if (direction === "sent") return { kind: "me" };
  if (senderId === null) return { kind: "shortcut" };
  const device = devices.find(({ deviceId }) => deviceId === senderId);
  return device ? { kind: "device", name: device.name } : { kind: "gone" };
}

function deliveryOf(item: Item, { devices, isOnline, absent, meter }: EntryContext): Delivery {
  const { itemId, body, state, targets } = item;
  const size = "size" in body ? body.size : null;
  switch (state.step) {
    case "received":
    case "offered":
      return { state: state.step };
    case "queued":
      return isOnline ? moving(null, null) : { state: "waiting" };
    case "uploading":
    case "downloading": {
      const { phase, transferred } = state;
      const percent =
        size === null || size === 0 || transferred === 0
          ? null
          : Math.min(99, Math.floor((transferred / size) * 100));
      if (phase === "paused") return { ...moving(percent, null), isPaused: true };
      if (!isOnline) return { state: "waiting" };
      return moving(percent, size === null ? null : meter.secondsLeft(itemId, transferred, size));
    }
    case "sent": {
      const others = devices.filter(
        ({ deviceId, isSelf }) => !isSelf && (targets === "all" || targets.includes(deviceId)),
      );
      const missing = others.filter(({ deviceId }) => !state.deliveredTo.includes(deviceId));
      const wasAbsent = absent.get(itemId);
      const pending = missing
        .filter(({ deviceId, isOnline: isOn }) => isOnline && !isOn && wasAbsent?.has(deviceId))
        .map(({ name }) => name);
      return {
        state: "sent",
        pending,
        isEverywhere: others.length > 0 && missing.length === 0,
      };
    }
    case "failed":
      return { state: "failed", reason: state.reason, next: nextStep(item, state.canRetry) };
  }
}

const moving = (percent: number | null, secondsLeft: number | null) =>
  ({ state: "moving", percent, secondsLeft, isPaused: false }) as const;

function nextStep({ direction, body }: Item, canRetry: boolean) {
  if (canRetry) return "retry";
  const isFile = body.kind === "file" || body.kind === "image";
  return direction === "sent" && isFile ? "choose-file" : "remove";
}

/** Whether a row would look the same. Then the old object stays, and the row does not render. */
export const isSameEntry = (a: Entry, b: Entry) => JSON.stringify(a) === JSON.stringify(b);
