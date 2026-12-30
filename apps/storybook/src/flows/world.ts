import {
  DEFAULT_SHORTCUTS,
  type Delivery,
  type EntryKind,
  type PictureSet,
  type Preferences,
  type Shortcut,
  type Shortcuts,
  type StartFailure,
  shortcutName,
  type ValidEntry,
} from "@sharely/features";
import type { Locale } from "@sharely/i18n";
import { demoClipboard, type Scene, sceneItems } from "./scenes.ts";
import { createItemActions } from "./world-items.ts";

/**
 * Pretend devices and the pretend server between them. Prototype only: S10 designs the real state.
 * Both devices of a flow run in their own frame and share one world.
 */
export type DeviceKind = "windows" | "mac" | "galaxy" | "iphone";

export interface Member {
  kind: DeviceKind;
  name: string;
  online: boolean;
}

export interface WorldItem {
  id: string;
  kind: EntryKind;
  body: string;
  size?: number;
  from: DeviceKind;
  /** Missing for items that were there from the start. */
  to?: readonly DeviceKind[];
  at: number;
  pinned: boolean;
  /** As the sender sees it. */
  delivery: Delivery;
  /** As each device that has it sees it. */
  receivers: Partial<Record<DeviceKind, Delivery>>;
}

export interface World {
  members: readonly Member[];
  offer: { serial: number; expiresAt: number; failures: number; replaced: boolean };
  /** Waits for a member to pick the matching pictures. */
  joining: DeviceKind | null;
  /** The newest device, while its connection can be taken back or its welcome is shown. */
  newest: { kind: DeviceKind; undoUntil: number | null } | null;
  ended: { kind: DeviceKind; reason: "cancelled" | "mismatch" } | null;
  /** Newest first. */
  items: readonly WorldItem[];
  sentCount: number;
  clipboards: Partial<Record<DeviceKind, string>>;
  /** The phone shows its lock screen, with one notification per new item. */
  locked: boolean;
  notices: readonly string[];
  offline: boolean;
  cameraDenied: boolean;
  shortcuts: Shortcuts;
  /** Computers that tried the shortcut or put it off. */
  practiced: readonly DeviceKind[];
  /** Apps that keep their own shortcuts. */
  exceptions: readonly string[];
  /** Apps whose overlap was already pointed out. */
  overlapsShown: readonly string[];
  preferences: Preferences;
  hasRecoveryCode: boolean;
}

export type Patch = Partial<World>;

export const DEMO_KEY = "SHRL-7K4M-Q2XP-9RTD-H6WB";
export const DEMO_RECOVERY = "SRCV-M4QX-7TBN-2HKD-W9RE-5CJP-V3YA-8GZF";
/** Pretends that another program registered this first. */
const TAKEN = "Ctrl+Alt+C";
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

const member = (kind: DeviceKind, online = true): Member => ({
  kind,
  name: deviceNames[kind],
  online,
});

export interface WorldOptions {
  locale: Locale;
  scene?: Scene | undefined;
  /** Already in the space at the start of the first scene. */
  firstDevice?: DeviceKind | undefined;
}

function startWorld({ locale, scene = "first", firstDevice }: WorldOptions): World {
  const first = firstDevice ? [member(firstDevice)] : [];
  return {
    members:
      scene === "first" ? first : [member("windows"), member("galaxy"), member("mac", false)],
    offer: newOffer(0),
    joining: null,
    newest: null,
    ended: null,
    items: sceneItems(scene, locale),
    sentCount: 0,
    clipboards: { galaxy: demoClipboard(locale), iphone: demoClipboard(locale) },
    locked: false,
    notices: [],
    offline: false,
    cameraDenied: false,
    shortcuts: DEFAULT_SHORTCUTS,
    practiced: scene === "first" ? [] : ["windows", "mac"],
    exceptions: [],
    overlapsShown: [],
    preferences: { autoCopy: false, autoShare: false, preview: false },
    hasRecoveryCode: false,
  };
}

export type WorldStore = ReturnType<typeof createWorld>;

export function createWorld(options: WorldOptions) {
  let world = startWorld(options);
  const listeners = new Set<() => void>();
  const update = (change: Patch) => {
    world = { ...world, ...change };
    for (const listener of listeners) listener();
  };
  const renew = (replaced = false) => update({ offer: newOffer(world.offer.serial + 1, replaced) });
  const add = (kind: DeviceKind, undoUntil: number | null) =>
    update({
      members: [...world.members, member(kind)],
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
    reset: () => update(startWorld(options)),
    renew,

    enter(kind: DeviceKind, entry: ValidEntry) {
      const fail = (failure: StartFailure) => failure;
      if (world.offline) return fail("offline");
      if (entry.kind === "recovery") {
        if (!world.hasRecoveryCode || entry.code !== DEMO_RECOVERY) return fail("recoveryRejected");
        update({ members: [...world.members, member(kind)], ended: null });
        return null;
      }
      if (entry.kind === "key") {
        if (entry.key !== DEMO_KEY) return fail("keyRejected");
        if (world.members.length > 0) return fail("keyUsed");
        update({
          members: [member(kind)],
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
        members: world.members.map((other) => (other.kind === kind ? { ...other, name } : other)),
      }),
    /** Takes all of them or none, like registering them with the system. */
    setShortcuts(next: Shortcuts): { taken: Shortcut } | null {
      const taken = Object.values(next).find((shortcut) => shortcutName(shortcut) === TAKEN);
      if (taken) return { taken };
      update({ shortcuts: next });
      return null;
    },
    disconnect: (kind: DeviceKind) =>
      update({
        members: world.members.filter((other) => other.kind !== kind),
        newest: null,
        ...(world.members.length === 1 ? { items: [], hasRecoveryCode: false } : {}),
      }),
    createRecoveryCode() {
      update({ hasRecoveryCode: true });
      return DEMO_RECOVERY;
    },
    ...createItemActions(() => world, update),
  };
}

export const nameOf = (world: World, kind: DeviceKind) =>
  world.members.find((other) => other.kind === kind)?.name ?? deviceNames[kind];
