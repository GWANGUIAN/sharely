import {
  type ClientSettings,
  createComputed,
  createObservable,
  type DeviceView,
  type GuestView,
  type Observable,
  type PushAddress,
  type SharelyClient,
} from "@sharely/client";
import type { Locale } from "@sharely/i18n";
import type { NotificationPermission, Unsubscribe } from "@sharely/platform";
import { type Entry, isCopied } from "../timeline/entry.ts";
import { rememberClipboard } from "./clipboard-memory.ts";
import { trackDeliveries } from "./deliveries.ts";
import { Inviting } from "./inviting.ts";
import { createIphoneShortcut, type IphoneShortcut } from "./iphone-shortcut.ts";
import type { Notify } from "./notice.ts";
import type { AppPorts } from "./ports.ts";
import type { PreferenceStore } from "./preferences.ts";
import { watchArrivals } from "./receiving.ts";
import { createRecoveryCodes, type RecoveryCodes } from "./recovery-code.ts";
import { createRemoving, type Removing } from "./removing.ts";
import { Sending } from "./sending.ts";
import { ShortcutRunner } from "./shortcuts.ts";
import { type Status, trackStatus } from "./status.ts";

/** How long a connection by QR code can be taken back. */
const UNDO_MS = 10_000;

/** A device that was just connected from this one. */
export interface NewArrival {
  deviceId: string;
  guest: GuestView;
  /** Set while the connection can be taken back. */
  undoUntil: number | null;
}

export interface SpaceParts {
  ports: AppPorts;
  client: SharelyClient;
  preferences: PreferenceStore;
  locale: Observable<Locale>;
  notify: Notify;
  isInFront: () => boolean;
  /** This device has just joined, so that the first screen says so. */
  isWelcome: boolean;
  /** It is not in the space any more. `isRefused`: another device took back the new connection. */
  onLeft: (isRefused: boolean) => void;
}

/** The space of this device, as the main screen needs it. */
export class Space {
  readonly id: string;
  readonly status: Observable<Status>;
  /** It tries to connect right now. */
  readonly isTrying: Observable<boolean>;
  readonly devices: Observable<readonly DeviceView[]>;
  readonly entries: Observable<readonly Entry[]>;
  readonly settings;
  /** The files of all items, as `FilePort` knows them. */
  readonly fileRefs: Observable<ReadonlySet<string>>;
  /** This device has just joined. Only matters until it has items. */
  readonly isWelcome: boolean;
  readonly arrival = createObservable<NewArrival | null>(null);
  /** The item that was copied last. */
  readonly copiedId = createObservable<string | null>(null);
  /** The item of the notification that opened the app. */
  readonly highlightedId = createObservable<string | null>(null);
  /** The item that the person most likely came for. Only where a copy needs a press in the app. */
  readonly offeredId = createObservable<string | null>(null);
  readonly permission = createObservable<NotificationPermission | null>(null);
  readonly inviting: Inviting;
  readonly sending: Sending;
  readonly removing: Removing;
  readonly recovery: RecoveryCodes;
  readonly iphoneShortcut: IphoneShortcut;
  /** Null on phones. */
  readonly shortcuts: ShortcutRunner | null;
  readonly #parts: SpaceParts;
  readonly #clipboard;
  readonly #stops: Unsubscribe[] = [];

  constructor(parts: SpaceParts) {
    this.#parts = parts;
    const { client, ports, preferences, notify, isInFront } = parts;
    const { clock, lifecycle } = ports.client;
    const { status, close } = trackStatus(client.connection);
    const isOnline = createComputed(() => status.get().step === "online");
    const deliveries = trackDeliveries(client, { isOnline, now: clock.now });
    this.#clipboard = rememberClipboard(ports.clipboard);
    this.id = client.spaceId;
    this.status = status;
    const isTrying = createComputed(() =>
      ["connecting", "authenticating", "syncing"].includes(client.connection.get().step),
    );
    this.isTrying = isTrying;
    this.devices = client.devices;
    this.entries = deliveries.entries;
    this.settings = createObservable<ClientSettings>(client.settings);
    const fileRefs = createComputed(() => {
      const refs = client.items.get().map(({ body }) => ("ref" in body ? body.ref : null));
      return new Set(refs.filter((ref) => ref !== null));
    });
    this.fileRefs = fileRefs;
    this.isWelcome = parts.isWelcome;
    this.sending = new Sending({ ...parts, clipboard: this.#clipboard });
    this.removing = createRemoving(client, deliveries, notify);
    this.recovery = createRecoveryCodes(client, this.#clipboard, notify);
    this.iphoneShortcut = createIphoneShortcut(client, this.#clipboard, notify);
    this.inviting = new Inviting({
      client,
      status,
      onAdded: ({ deviceId, guest, isUnasked }) => {
        const undoUntil = isUnasked ? clock.now() + UNDO_MS : null;
        this.#showArrival({ deviceId, guest, undoUntil });
      },
    });
    const { entries, sending } = this;
    this.shortcuts = ports.shortcuts
      ? new ShortcutRunner({
          ...{ ports, client, preferences, sending, entries, isOnline, isInFront },
          shortcuts: ports.shortcuts,
        })
      : null;
    this.#stops.push(
      close,
      deliveries.close,
      status.subscribe(isOnline.invalidate),
      client.items.subscribe(fileRefs.invalidate),
      client.connection.subscribe(isTrying.invalidate),
      status.subscribe(this.#checkRemoved),
      watchArrivals({ ...parts, copy: (id) => this.#write(id), onMissed: this.#offer }),
      this.#shareCopies(),
      lifecycle.subscribe((event) => {
        if (event === "paused") this.removing.finish();
        if (event === "resumed") {
          void this.#readPermission();
          void this.shortcuts?.readAccess();
        }
      }),
      ports.notifications.onOpen(this.#open),
      () => this.inviting.close(),
      () => this.removing.finish(),
      () => void this.shortcuts?.close(),
      () => this.#cancelArrival(),
    );
  }

  /** Looks at what is copied in other apps only while the person wants that to be sent. */
  #shareCopies(): Unsubscribe {
    const { ports, preferences } = this.#parts;
    if (!ports.capabilities.autoShareOnCopy) return () => undefined;
    let stop: Unsubscribe | null = null;
    const follow = () => {
      const { autoShare } = preferences.get();
      if (autoShare === (stop !== null)) return;
      stop?.();
      stop = autoShare
        ? this.#clipboard.watch((snapshot) => {
            if (snapshot.content.kind !== "text") return;
            void this.sending.share(snapshot, { trigger: "automatic" });
          })
        : null;
    };
    const unsubscribe = preferences.subscribe(follow);
    follow();
    return () => {
      unsubscribe();
      stop?.();
    };
  }

  start() {
    void this.#readPermission();
    void this.shortcuts?.start();
    this.#parts.client.start();
  }

  close() {
    for (const stop of this.#stops) stop();
    this.#parts.client.close();
  }

  // The native part of a phone

  /** Leaves the work to the native part. Once it resolves, nothing is written any more. */
  handOver = () => this.#parts.client.handOver();
  /** Goes on with what the native part has changed. */
  takeBack = () => this.#parts.client.takeBack();
  setPushAddress = (address: PushAddress) => this.#parts.client.setPushAddress(address);

  // Connection

  checkConnection = () => this.#parts.client.reconnect();
  /** Takes over from another window. */
  takeOver = () => this.#parts.client.start();

  /** Only worth a message of its own when the person has not seen anything of the space yet. */
  readonly #checkRemoved = () => {
    const status = this.status.get();
    if (status.step !== "stopped" || status.reason !== "removed") return;
    if (this.isWelcome && this.entries.get().length === 0) void this.forget(true);
  };

  /** Starts over after this device was shut out. */
  async forget(isRefused = false): Promise<void> {
    const forgotten = await this.#parts.client.forget();
    if (forgotten.ok) this.#parts.onLeft(isRefused);
    else this.#parts.notify({ tone: "danger", say: (text) => text("devices.notForgotten") });
  }

  // Items

  /** Text and links go to the clipboard, images and files open. */
  use = async (entry: Entry) => {
    if (!isCopied(entry)) return this.#openFile(entry.id);
    const copied = await this.#write(entry.id);
    if (copied) return;
    this.#parts.notify({ tone: "danger", say: (text) => text("item.notCopied") });
  };

  openLink = async (entry: Entry) => {
    const opened = await this.#parts.ports.opener.openLink(entry.body);
    if (!opened.ok) this.#parts.notify({ tone: "danger", say: (text) => text("item.notOpened") });
  };

  pin = async (id: string, isPinned: boolean) => {
    const pinned = await this.#parts.client.setPinned(id, isPinned);
    if (!pinned.ok) this.#tellNotPossible();
  };
  pause = (id: string) => void this.#parts.client.pause(id);
  resume = (id: string) => void this.#parts.client.resume(id);
  download = async (id: string) => {
    const started = await this.#parts.client.download(id);
    if (!started.ok) this.#tellNotPossible();
  };

  async #openFile(id: string) {
    const { client, ports, notify } = this.#parts;
    const body = client.items.get().find(({ itemId }) => itemId === id)?.body;
    const ref = body && "ref" in body ? body.ref : null;
    const opened = ref === null ? null : await ports.opener.openFile(ref);
    if (opened?.ok) return;
    const isGone = opened?.error === "missing" || !opened;
    notify({ tone: "danger", say: (text) => text(isGone ? "item.fileGone" : "item.notOpened") });
  }

  /** Browsers allow this only right after a click, so a short text is written without a detour. */
  async #write(id: string): Promise<boolean> {
    const { client } = this.#parts;
    const body = client.items.get().find(({ itemId }) => itemId === id)?.body;
    const isWhole = body?.kind === "text" && !body.isPreview;
    const short = isWhole ? body.text : body?.kind === "link" ? body.url : null;
    const whole = short === null ? await client.readText(id) : null;
    if (whole && !whole.ok) return false;
    const written = await this.#clipboard.write(short ?? whole?.value ?? "");
    if (written.ok) this.copiedId.set(id);
    return written.ok;
  }

  readonly #open = (id: string) => {
    const entry = this.entries.get().find((other) => other.id === id);
    if (!entry) return;
    this.highlightedId.set(id);
    const { backgroundClipboardWrite } = this.#parts.ports.capabilities;
    if (isCopied(entry) && backgroundClipboardWrite) void this.use(entry);
    else this.#offer(id);
  };
  readonly #offer = (id: string) => {
    const { backgroundClipboardWrite } = this.#parts.ports.capabilities;
    if (!backgroundClipboardWrite) this.offeredId.set(id);
  };
  closeOffer = () => this.offeredId.set(null);

  // Devices

  rename = async (name: string) => {
    const renamed = await this.#parts.client.rename(name);
    if (!renamed.ok) {
      this.#parts.notify({ tone: "danger", say: (text) => text("devices.notRenamed") });
    }
  };

  /** Shuts a device out, or takes this one out of the space. */
  removeDevice = async ({ deviceId, name, isSelf }: DeviceView) => {
    const { client, notify, onLeft } = this.#parts;
    const removed = isSelf ? await client.leave() : await client.removeDevice(deviceId);
    if (!removed.ok) {
      const isOffline = removed.error === "offline";
      const key = isOffline ? "devices.notRemovedOffline" : "devices.notRemoved";
      return notify({ tone: "danger", say: (text) => text(key) });
    }
    notify({ tone: "success", say: (text) => text("devices.removed", { device: name }) });
    if (isSelf) onLeft(false);
  };

  undoArrival = () => {
    const arrival = this.arrival.get();
    if (!arrival) return;
    this.#hideArrival();
    const { name, kind } = arrival.guest;
    const device = { deviceId: arrival.deviceId, name, kind, isSelf: false, isOnline: true };
    void this.removeDevice(device);
  };

  #cancelArrival: Unsubscribe = () => undefined;
  #showArrival(arrival: NewArrival) {
    this.#cancelArrival();
    this.arrival.set(arrival);
    this.#cancelArrival = this.#parts.ports.client.clock.schedule(UNDO_MS, this.#hideArrival);
  }
  readonly #hideArrival = () => {
    this.#cancelArrival();
    this.arrival.set(null);
  };

  // Settings

  changeSettings = async (changes: Partial<ClientSettings>) => {
    const { client, notify } = this.#parts;
    const saved = await client.updateSettings(changes);
    this.settings.set(client.settings);
    if (!saved.ok) notify({ tone: "danger", say: (text) => text("settings.notSaved") });
  };

  async #readPermission() {
    this.permission.set(await this.#parts.ports.notifications.permission());
  }
  /** Call it directly from a click, as browsers want. */
  askPermission = async () => {
    this.permission.set(await this.#parts.ports.notifications.requestPermission());
  };

  #tellNotPossible() {
    this.#parts.notify({ say: (text) => text("item.notPossible") });
  }
}
