import type { PictureSet, StartEntry, StartFailure } from "@sharely/features";

/**
 * Pretend devices and the pretend server between them. Prototype only: S10 designs the real state.
 * Both devices of a flow run in their own frame and share one world.
 */
export type DeviceKind = "windows" | "mac" | "galaxy" | "iphone";

export interface Member {
  kind: DeviceKind;
  name: string;
}

export interface World {
  members: readonly Member[];
  offer: { serial: number; expiresAt: number; failures: number; replaced: boolean };
  /** Waits for a member to pick the matching pictures. */
  joining: DeviceKind | null;
  /** The newest device, while its connection can be taken back or its welcome is shown. */
  newest: { kind: DeviceKind; undoUntil: number | null } | null;
  ended: { kind: DeviceKind; reason: "cancelled" | "mismatch" } | null;
  greetings: readonly { from: string; id: number }[];
  offline: boolean;
  cameraDenied: boolean;
}

export const DEMO_KEY = "SHRL-7K4M-Q2XP-9RTD-H6WB";
export const OFFER_SECONDS = 120;
const UNDO_SECONDS = 10;
const MAX_FAILURES = 5;
const CODES = ["482913", "307564", "915248", "640827"] as const;
const PICTURES: readonly PictureSet[] = [
  ["whale", "cactus", "bike"],
  ["moon", "apple", "key"],
  ["boat", "umbrella", "cat"],
  ["cactus", "moon", "boat"],
];

export const deviceNames: Record<DeviceKind, string> = {
  windows: "DESKTOP-7Q2",
  mac: "MacBook Air",
  galaxy: "Galaxy S20+",
  iphone: "iPhone",
};

export const codeOf = ({ offer }: World) => CODES[offer.serial % CODES.length] ?? CODES[0];
export const picturesOf = ({ offer }: World): PictureSet =>
  PICTURES[offer.serial % PICTURES.length] ?? ["whale", "cactus", "bike"];
export const pictureChoices = PICTURES;

const newOffer = (serial: number, replaced = false): World["offer"] => ({
  serial,
  replaced,
  failures: 0,
  expiresAt: Date.now() + OFFER_SECONDS * 1000,
});

const emptyWorld = (): World => ({
  members: [],
  offer: newOffer(0),
  joining: null,
  newest: null,
  ended: null,
  greetings: [],
  offline: false,
  cameraDenied: false,
});

export type WorldStore = ReturnType<typeof createWorld>;

export function createWorld(firstDevice?: DeviceKind) {
  const start = (): World => ({
    ...emptyWorld(),
    members: firstDevice ? [{ kind: firstDevice, name: deviceNames[firstDevice] }] : [],
  });
  let world = start();
  const listeners = new Set<() => void>();
  const update = (change: Partial<World>) => {
    world = { ...world, ...change };
    for (const listener of listeners) listener();
  };
  const renew = (replaced = false) => update({ offer: newOffer(world.offer.serial + 1, replaced) });
  const add = (kind: DeviceKind, undoUntil: number | null) =>
    update({
      members: [...world.members, { kind, name: deviceNames[kind] }],
      newest: { kind, undoUntil },
      joining: null,
      ended: null,
      offer: newOffer(world.offer.serial + 1),
    });

  return {
    get: () => world,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    update,
    reset: () => update(start()),
    renew,

    enter(kind: DeviceKind, entry: Extract<StartEntry, { kind: "code" | "key" }>) {
      const fail = (failure: StartFailure) => failure;
      if (world.offline) return fail("offline");
      if (entry.kind === "key") {
        if (entry.key !== DEMO_KEY) return fail("keyRejected");
        if (world.members.length > 0) return fail("keyUsed");
        update({
          members: [{ kind, name: deviceNames[kind] }],
          offer: newOffer(world.offer.serial),
        });
        return null;
      }
      if (world.members.length > 0 && entry.code === codeOf(world)) {
        update({ joining: kind, ended: null });
        return null;
      }
      const failures = world.offer.failures + 1;
      if (failures < MAX_FAILURES) {
        update({ offer: { ...world.offer, failures } });
        return fail("codeWrong");
      }
      renew(true);
      return fail("codeReplaced");
    },
    /** The QR code carries its own secret, so scanning connects without another question. */
    scan: (kind: DeviceKind) => add(kind, Date.now() + UNDO_SECONDS * 1000),
    pick(set: PictureSet | null) {
      const { joining } = world;
      if (!joining) return;
      if (set?.join() === picturesOf(world).join()) return add(joining, null);
      update({ joining: null, ended: { kind: joining, reason: "mismatch" } });
      renew();
    },
    stopJoining: () => update({ joining: null }),
    undo() {
      const { newest } = world;
      if (!newest) return;
      update({
        members: world.members.filter(({ kind }) => kind !== newest.kind),
        newest: null,
        ended: { kind: newest.kind, reason: "cancelled" },
      });
    },
    rename: (kind: DeviceKind, name: string) =>
      update({
        members: world.members.map((member) =>
          member.kind === kind ? { ...member, name } : member,
        ),
      }),
    greet: (kind: DeviceKind) =>
      update({
        greetings: [{ id: world.greetings.length, from: nameOf(world, kind) }, ...world.greetings],
        newest: null,
      }),
  };
}

export const nameOf = (world: World, kind: DeviceKind) =>
  world.members.find((member) => member.kind === kind)?.name ?? deviceNames[kind];
