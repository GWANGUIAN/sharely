import type { Delivery, Entry, EntryKind } from "@sharely/features";
import { type DeviceKind, nameOf, type Patch, type World, type WorldItem } from "./world.ts";

const LARGE_FILE = 50_000_000;
const LARGEST_FILE = 500_000_000;
const STEP_MS = 400;
const STEP_PERCENT = 5;

/** The items one device can see, as its timeline shows them. */
export function entriesFor(world: World, viewer: DeviceKind): Entry[] {
  return world.items.flatMap(({ from, receivers, delivery, ...item }) => {
    const mine = from === viewer;
    const shown = mine ? delivery : receivers[viewer];
    return shown ? [{ ...item, mine, from: nameOf(world, from), delivery: shown }] : [];
  });
}

/** Pretend sending, receiving and deleting. */
export function createItemActions(get: () => World, update: (patch: Patch) => void) {
  const change = (id: string, edit: (item: WorldItem) => WorldItem) =>
    update({ items: get().items.map((item) => (item.id === id ? edit(item) : item)) });

  const deliver = (item: WorldItem): WorldItem => {
    const { members } = get();
    const large = (item.size ?? 0) > LARGE_FILE;
    const reached = members.filter(({ kind, online }) => item.to?.includes(kind) && online);
    const pending = members.filter(({ kind, online }) => item.to?.includes(kind) && !online);
    const arrived: Delivery = { state: large ? "offered" : "received" };
    return {
      ...item,
      delivery: { state: "sent", pending: pending.map(({ name }) => name) },
      receivers: Object.fromEntries(reached.map(({ kind }) => [kind, arrived])),
    };
  };
  const begin = (item: WorldItem): WorldItem => {
    if (get().offline) return { ...item, delivery: { state: "waiting" } };
    if (item.size === undefined) return deliver(item);
    return { ...item, delivery: moving(0) };
  };

  // The network of the prototype: everything that moves gets a little further.
  const step = () => {
    const { items, offline } = get();
    if (offline || !items.some(isMoving)) return;
    update({
      items: items.map((item) => {
        const next = advance(item.delivery);
        const receivers = Object.fromEntries(
          Object.entries(item.receivers).map(([kind, delivery]) => [
            kind,
            advance(delivery) ?? { state: "received" as const },
          ]),
        );
        return next ? { ...item, delivery: next, receivers } : deliver(item);
      }),
    });
  };
  setInterval(step, STEP_MS);

  return {
    send(
      from: DeviceKind,
      content: { kind?: EntryKind; body: string; size?: number },
      to: readonly string[],
    ) {
      const {
        kind = /^https?:\/\/\S+$/.test(content.body.trim()) ? "link" : "text",
        body,
        size,
      } = content;
      const item: WorldItem = {
        id: `sent-${get().sentCount}`,
        from,
        kind,
        body,
        ...(size === undefined ? {} : { size }),
        at: Date.now(),
        pinned: false,
        to: get()
          .members.map((member) => member.kind)
          .filter((other) => to.includes(other)),
        delivery: { state: "waiting" },
        receivers: {},
      };
      const tooLarge = (size ?? 0) > LARGEST_FILE;
      const started: WorldItem = tooLarge
        ? { ...item, delivery: { state: "failed", reason: "tooLarge" } }
        : begin(item);
      update({
        items: [started, ...get().items],
        sentCount: get().sentCount + 1,
        notices: get().locked ? [started.id, ...get().notices] : [],
      });
    },
    setPaused: (id: string, paused: boolean) =>
      change(id, (item) => ({
        ...item,
        delivery: item.delivery.state === "moving" ? { ...item.delivery, paused } : item.delivery,
        receivers: Object.fromEntries(
          Object.entries(item.receivers).map(([kind, delivery]) => [
            kind,
            delivery.state === "moving" ? { ...delivery, paused } : delivery,
          ]),
        ),
      })),
    retry: (id: string) =>
      change(id, (item) =>
        begin({ ...item, at: Date.now(), to: item.to ?? othersOf(get(), item.from) }),
      ),
    replaceFile: (id: string, body: string, size: number) =>
      change(id, (item) =>
        begin({ ...item, body, size, to: item.to ?? othersOf(get(), item.from) }),
      ),
    download: (id: string, kind: DeviceKind) =>
      change(id, (item) => ({ ...item, receivers: { ...item.receivers, [kind]: moving(0) } })),
    pin: (id: string, pinned: boolean) => change(id, (item) => ({ ...item, pinned })),
    /** Returns a way to bring it back. */
    remove(id: string) {
      const before = get().items;
      update({ items: before.filter((item) => item.id !== id) });
      return () => update({ items: before });
    },
    setOffline(offline: boolean) {
      update({ offline });
      update({
        items: get().items.map((item) => {
          if (offline && item.delivery.state === "moving") {
            return { ...item, delivery: { state: "waiting" } };
          }
          return !offline && item.delivery.state === "waiting" ? begin(item) : item;
        }),
      });
    },
  };
}

const othersOf = ({ members }: World, from: DeviceKind) =>
  members.map(({ kind }) => kind).filter((kind) => kind !== from);

const moving = (percent: number): Delivery => ({
  state: "moving",
  percent,
  secondsLeft: Math.ceil(((100 - percent) / STEP_PERCENT) * (STEP_MS / 1000)),
  paused: false,
});

const isMoving = ({ delivery, receivers }: WorldItem) =>
  [delivery, ...Object.values(receivers)].some(({ state }) => state === "moving");

/** `null` once it is complete. */
function advance(delivery: Delivery): Delivery | null {
  if (delivery.state !== "moving" || delivery.paused) return delivery;
  const percent = delivery.percent + STEP_PERCENT;
  return percent >= 100 ? null : moving(percent);
}
