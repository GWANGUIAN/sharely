import { DEVICE_NAME_LENGTH, err, ok, type Result } from "@sharely/core";
import { type DeviceKeys, sign } from "@sharely/crypto";
import type { StorageError, Unsubscribe } from "@sharely/platform";
import { authBytes, type PushAddress } from "@sharely/protocol";
import { Connection, type ConnectionState } from "./connection.ts";
import { type DeviceError, Devices, type DeviceView } from "./devices.ts";
import { loadKeys } from "./identity.ts";
import { ItemActions } from "./item-actions.ts";
import type { Item } from "./item-view.ts";
import { failureOf, forgetSpace } from "./membership.ts";
import type { Observable } from "./observable.ts";
import { Outbox } from "./outbox.ts";
import { type Invitation, invite } from "./pairing/invite.ts";
import { type ClientPorts, type StorageFailure, storageFailure } from "./ports.ts";
import type { ClientSettings, ItemRecord } from "./records.ts";
import { Recovery, type RecoveryError, type RecoveryState } from "./recovery.ts";
import { RelayHttp } from "./relay-http.ts";
import { CLEANUP_MS, cleanUp } from "./retention.ts";
import { Shortcut } from "./shortcut.ts";
import { Store } from "./store.ts";
import { Sync } from "./sync.ts";
import { Downloads } from "./transfer/downloads.ts";
import { Uploads } from "./transfer/uploads.ts";

export type OpenClientError =
  | StorageFailure
  /** This device is in no space yet. Use `createSpace` or `joinSpace`. */
  | "no-space"
  /** The keys or the list of devices cannot be read. The device has to join again. */
  | "damaged";

/** Reads what this device has saved. Works without a network; `start` connects. */
export async function openClient(
  ports: ClientPorts,
): Promise<Result<SharelyClient, OpenClientError>> {
  const keys = await loadKeys(ports.secureStore);
  if (!keys.ok) {
    if (keys.error === "missing") return err("no-space");
    return err(keys.error === "damaged" ? "damaged" : failureOf(keys.error));
  }
  const store = await Store.open(ports.database, keys.value, ports.onProblem);
  if (store.ok) {
    await cleanUp(ports, store.value);
    return ok(new SharelyClient(ports, keys.value, store.value));
  }
  const { error } = store;
  return err(error === "no-space" || error === "damaged" ? error : storageFailure(error));
}

/** One device in its space. Everything that changes is an `Observable`. */
export class SharelyClient {
  readonly spaceId: string;
  readonly deviceId: string;
  readonly connection: Observable<ConnectionState>;
  /** Newest first, in the order in which this device got them. */
  readonly items: Observable<readonly Item[]>;
  readonly devices: Observable<readonly DeviceView[]>;
  /** Whether there is a recovery code. The code itself is shown only once. */
  readonly recovery: Observable<RecoveryState>;
  /** The shortcut of an iPhone. */
  readonly shortcut: Shortcut;
  readonly #ports: ClientPorts;
  readonly #keys: DeviceKeys;
  readonly #store: Store;
  readonly #link: Connection;
  readonly #http: RelayHttp;
  readonly #sync: Sync;
  readonly #outbox: Outbox;
  readonly #uploads: Uploads;
  readonly #downloads: Downloads;
  readonly #devices: Devices;
  readonly #recovery: Recovery;
  readonly #actions: ItemActions;
  #unsubscribe: Unsubscribe[] = [];
  #cancelCleanup: Unsubscribe = () => undefined;

  /** Use `openClient`. */
  constructor(ports: ClientPorts, keys: DeviceKeys, store: Store) {
    const { deviceId, roster } = store.state;
    const { spaceId } = roster.roster;
    this.#ports = ports;
    this.#keys = keys;
    this.#store = store;
    this.spaceId = spaceId;
    this.deviceId = deviceId;
    const { audience } = ports.relay;
    this.#link = new Connection(ports, spaceId, {
      authenticate: async (challenge) => {
        const signature = await sign(keys, authBytes({ audience, spaceId, deviceId, challenge }));
        return { type: "auth", spaceId, deviceId, signature };
      },
      onWelcome: async ({ left }) => {
        this.#sync.start();
        this.#devices.setLeft(left);
      },
      onMessage: (message) => this.#sync.receive(message),
      onLost: (isSilent) => this.#onLost(isSilent),
    });
    this.connection = this.#link.state;
    this.#http = new RelayHttp(ports.relay, ports.clock, this.#link);
    this.#devices = new Devices(ports, store, this.#link, keys);
    this.#recovery = new Recovery(ports, store, this.#http, this.#devices);
    this.shortcut = new Shortcut(store, this.#http, this.#devices);
    const parts = { ports, store, connection: this.#link };
    this.#uploads = new Uploads(ports, store, this.#http, this.#link, () => {
      void this.#outbox.pump();
    });
    this.#downloads = new Downloads(ports, store, this.#http, this.#link, (itemId) =>
      this.#sync.acknowledge(itemId),
    );
    this.#outbox = new Outbox(ports, store, this.#link, (itemId) => this.#uploads.start(itemId));
    const transfers = { uploads: this.#uploads, downloads: this.#downloads };
    const onRemoved = (item: ItemRecord) => this.#endTransfer(item);
    this.#sync = new Sync({
      ...parts,
      ...transfers,
      outbox: this.#outbox,
      devices: this.#devices,
      onRemoved,
    });
    this.#actions = new ItemActions({ ...parts, ...transfers, outbox: this.#outbox, onRemoved });
    this.items = store.items;
    this.devices = this.#devices.list;
    this.recovery = this.#recovery.state;
  }

  get settings(): ClientSettings {
    return this.#store.state.settings;
  }

  /** Connects, and stays connected until `close`. Also takes over from another window. */
  start() {
    if (this.#link.state.get().step !== "stopped") return;
    this.#pause();
    this.#unsubscribe = [
      this.#ports.lifecycle.subscribe((event) => {
        if (event === "resumed" || event === "online") this.#link.wake();
      }),
      this.#link.state.subscribe(() => {
        if (this.#link.isReady) this.#onReady();
      }),
    ];
    this.#planCleanup();
    this.#link.start();
  }

  /** Tries to connect now instead of waiting for the next attempt. */
  reconnect() {
    this.#link.wake();
  }

  /** Ends all work. What is not finished goes on at the next start. */
  close() {
    this.#link.stop("closed");
    this.#pause();
  }

  /**
   * Leaves the work to another part of the app that uses the same database, such as the native one
   * of a phone. Once it resolves, nothing is written any more.
   */
  async handOver(): Promise<void> {
    this.close();
    await this.#store.commit(() => undefined);
  }

  /** Goes on after `handOver`, with everything that the other part has changed. */
  async takeBack(): Promise<Result<void, StorageFailure>> {
    const { onProblem } = this.#ports;
    const read = await this.#store.reload(this.#keys, onProblem);
    if (read.ok) {
      await this.#cleanUp();
      this.start();
      return read;
    }
    if (read.error !== "no-space" && read.error !== "damaged") {
      return err(storageFailure(read.error));
    }
    return err("storage-unavailable");
  }

  /** Where the relay wakes this device when it is not connected. Needs a connection. */
  async setPushAddress(address: PushAddress): Promise<boolean> {
    const path = `/v1/spaces/${this.spaceId}/push`;
    const headers = { "Content-Type": "application/json" };
    const body = JSON.stringify(address);
    return (await this.#http.request({ method: "PUT", path, headers, body })).ok;
  }

  #pause() {
    for (const unsubscribe of this.#unsubscribe) unsubscribe();
    this.#unsubscribe = [];
    this.#cancelCleanup();
    this.#uploads.close();
    this.#downloads.close();
  }

  #onReady() {
    void this.#outbox.pump();
    this.#uploads.resumeAll();
    this.#downloads.resumeAll();
  }

  #onLost(isSilent: boolean) {
    this.#sync.reset();
    this.#outbox.reset();
    this.#devices.connectionLost();
    if (!isSilent) return;
    // The computer slept. Its other requests are as dead as this connection.
    this.#uploads.abortRequests();
    this.#downloads.abortRequests();
  }

  #endTransfer(item: ItemRecord) {
    this.#uploads.forget(item);
    this.#downloads.forget(item);
  }

  #planCleanup() {
    this.#cancelCleanup();
    this.#cancelCleanup = this.#ports.clock.schedule(CLEANUP_MS, async () => {
      this.#planCleanup();
      await this.#cleanUp();
    });
  }

  async #cleanUp() {
    for (const item of await cleanUp(this.#ports, this.#store)) this.#endTransfer(item);
  }

  // Items

  sendText: ItemActions["sendText"] = (...args) => this.#actions.sendText(...args);
  sendLink: ItemActions["sendLink"] = (...args) => this.#actions.sendLink(...args);
  sendFile: ItemActions["sendFile"] = (...args) => this.#actions.sendFile(...args);
  remove: ItemActions["remove"] = (...args) => this.#actions.remove(...args);
  setPinned: ItemActions["setPinned"] = (...args) => this.#actions.setPinned(...args);
  pause: ItemActions["pause"] = (...args) => this.#actions.pause(...args);
  resume: ItemActions["resume"] = (...args) => this.#actions.resume(...args);
  download: ItemActions["download"] = (...args) => this.#actions.download(...args);
  retry: ItemActions["retry"] = (...args) => this.#actions.retry(...args);
  readText: ItemActions["readText"] = (...args) => this.#actions.readText(...args);

  async updateSettings(changes: Partial<ClientSettings>): Promise<Result<void, StorageFailure>> {
    const saved: Result<void, StorageError> = await this.#store.commit((transaction) =>
      transaction.setSettings({ ...this.#store.state.settings, ...changes }),
    );
    if (!saved.ok) return err(storageFailure(saved.error));
    await this.#cleanUp();
    return saved;
  }

  // Devices

  async rename(name: string): Promise<Result<void, DeviceError>> {
    const clean = name.trim();
    if (clean === "" || clean.length > DEVICE_NAME_LENGTH) return err("refused");
    return done(await this.#devices.rename(clean));
  }

  /** Shuts another device out. It cannot read anything that comes after. */
  async removeDevice(deviceId: string): Promise<Result<void, DeviceError>> {
    if (deviceId === this.deviceId) return err("refused");
    return done(await this.#devices.remove([deviceId]));
  }

  /** Lets the relay take content from the iPhone shortcut, or stops that. */
  async setShortcut(isOn: boolean): Promise<Result<void, DeviceError>> {
    return done(await this.#devices.setShortcut(isOn));
  }

  /** Makes a recovery code, and ends the one before it. Show it now: it cannot be read again. */
  createRecoveryCode(): Promise<Result<string, RecoveryError>> {
    return this.#recovery.create();
  }

  /** Ends the recovery code. */
  removeRecoveryCode(): Promise<Result<void, RecoveryError>> {
    return this.#recovery.remove();
  }

  /** Shows the codes that let a new device in. */
  invite(): Invitation {
    const ports = this.#ports;
    return invite({ ports, store: this.#store, http: this.#http, devices: this.#devices });
  }

  /** Takes this device out of the space and deletes what it has saved. Received files stay. */
  async leave(): Promise<Result<void, "offline" | StorageFailure>> {
    const isOut = await this.#leaveSpace();
    if (!isOut) return err("offline");
    this.close();
    return forgetSpace(this.#ports);
  }

  #leaveSpace(): Promise<boolean> {
    if (!this.#link.isReady) return Promise.resolve(false);
    return new Promise((resolve) => {
      const finish = (isOut: boolean) => {
        cancel();
        unsubscribe();
        resolve(isOut);
      };
      const cancel = this.#ports.clock.schedule(LEAVE_MS, () => finish(false));
      const unsubscribe = this.#link.state.subscribe(() => {
        const state = this.#link.state.get();
        // The relay hangs up, and refuses this device when it comes back.
        if (state.step === "stopped") finish(state.reason === "removed");
        else if (state.step === "ready") this.#link.leave();
      });
      this.#link.leave();
    });
  }

  /** Deletes the space from this device only, for one that was removed or cannot connect. */
  async forget(): Promise<Result<void, StorageFailure>> {
    this.close();
    return forgetSpace(this.#ports);
  }
}

const LEAVE_MS = 30_000;

const done = (result: Result<unknown, DeviceError>): Result<void, DeviceError> =>
  result.ok ? ok(undefined) : result;
