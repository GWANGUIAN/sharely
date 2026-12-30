import type { Device, DeviceKind, RecoveryKeys, Roster } from "@sharely/core";
import { err, ok, type Result } from "@sharely/core";
import {
  changeRoster,
  createInbox,
  type DeviceKeys,
  nextSpaceKey,
  type RosterChange,
  type SpaceKey,
  sealForAll,
  type VerifiedRoster,
} from "@sharely/crypto";
import type { ErrorCode } from "@sharely/protocol";
import type { Connection } from "./connection.ts";
import { createComputed, type Observable } from "./observable.ts";
import type { ClientPorts } from "./ports.ts";
import { createSerial } from "./serial.ts";
import type { Store } from "./store.ts";

export interface DeviceView {
  deviceId: string;
  name: string;
  kind: DeviceKind;
  isSelf: boolean;
  isOnline: boolean;
}

export type DeviceError =
  /** There is no connection, or it broke and did not come back in time. */
  | "offline"
  | "too-many-devices"
  /** This device has no usable space key, or the relay does not accept the change. */
  | "refused";

interface Change extends RosterChange {
  /** Makes a new space key, so that a removed device cannot read what comes next. */
  rotate?: boolean;
}
/** What the list of devices should become, or null when it already is. */
type Goal = (roster: Roster) => Change | null;

interface Signed {
  roster: VerifiedRoster;
  key: SpaceKey;
}

type Answer = "applied" | "lost" | ErrorCode;

const PATIENCE_MS = 30_000;
/** So that not all devices remove the same one at the same moment. */
const SPREAD_MS = 2_000;
const ROSTER_ERRORS: readonly ErrorCode[] = ["REVISION_CONFLICT", "ROSTER_INVALID", "DEVICE_LIMIT"];

/** The devices of the space. Every change is a new list, signed by this device. */
export class Devices {
  readonly list: Observable<readonly DeviceView[]>;
  readonly keys: DeviceKeys;
  readonly #view: ReturnType<typeof createComputed<readonly DeviceView[]>>;
  readonly #ports: ClientPorts;
  readonly #store: Store;
  readonly #connection: Connection;
  readonly #oneByOne = createSerial();
  #online: ReadonlySet<string> = new Set();
  #left: readonly string[] = [];
  #answer: ((answer: Answer) => void) | null = null;

  constructor(ports: ClientPorts, store: Store, connection: Connection, keys: DeviceKeys) {
    this.#ports = ports;
    this.#store = store;
    this.#connection = connection;
    this.keys = keys;
    this.#view = createComputed(() => {
      const { deviceId: self, roster } = store.state;
      return roster.roster.devices.map(({ deviceId, name, kind }) => {
        const isOnline = this.#online.has(deviceId);
        return { deviceId, name, kind, isSelf: deviceId === self, isOnline };
      });
    });
    this.list = this.#view;
    store.rosterChanges.subscribe(this.#view.invalidate);
  }

  setOnline(deviceIds: readonly string[]) {
    this.#online = new Set(deviceIds);
    this.#view.invalidate();
  }

  /** These devices left on their own. One of the others has to take them out of the list. */
  setLeft(deviceIds: readonly string[]) {
    this.#left = deviceIds;
    if (deviceIds.length === 0) return;
    this.#ports.clock.schedule(this.#ports.random() * SPREAD_MS, () => {
      // When it fails, the relay names them again at the next connection.
      void this.remove(this.#left);
    });
  }

  rosterApplied() {
    this.#settle("applied");
  }

  connectionLost() {
    this.setOnline([]);
    this.#settle("lost");
  }

  /** Returns whether the error answers a change of the list. */
  refused(code: ErrorCode): boolean {
    if (!this.#answer || !ROSTER_ERRORS.includes(code)) return false;
    this.#settle(code);
    return true;
  }

  #settle(answer: Answer) {
    this.#answer?.(answer);
    this.#answer = null;
  }

  rename(name: string) {
    const self = this.#store.state.deviceId;
    return this.#change(({ devices }) => {
      if (devices.some((device) => device.deviceId === self && device.name === name)) return null;
      return {
        devices: devices.map((device) => (device.deviceId === self ? { ...device, name } : device)),
      };
    });
  }

  remove(deviceIds: readonly string[]) {
    const self = this.#store.state.deviceId;
    const isGone = ({ deviceId }: Device) => deviceId !== self && deviceIds.includes(deviceId);
    return this.#change(({ devices }) =>
      devices.some(isGone)
        ? { devices: devices.filter((device) => !isGone(device)), rotate: true }
        : null,
    );
  }

  /** Lets the relay take content from the iPhone shortcut, or stops it. */
  setShortcut(isOn: boolean) {
    return this.#change(({ inbox }) => {
      if ((inbox !== null) === isOn) return null;
      return isOn ? { needsInbox: true } : { inbox: null };
    });
  }

  /** Sets the keys that belong to a recovery code. Those of an old code do not work any more. */
  setRecovery(keys: RecoveryKeys | null) {
    return this.#change(({ recovery }) => {
      if (recovery?.signKey === keys?.signKey) return null;
      return { recovery: keys, rotate: recovery !== null };
    });
  }

  /** Returns the list that this device signed: the new device trusts no other. */
  async add(guest: Device): Promise<Result<Signed, DeviceError>> {
    const added = await this.#change(({ devices }) =>
      devices.some(({ deviceId }) => deviceId === guest.deviceId)
        ? null
        : { devices: [...devices, guest] },
    );
    if (!added.ok) return added;
    return added.value ? ok(added.value) : err("refused");
  }

  #change(goal: Goal | ((roster: Roster) => { needsInbox: true } | Change | null)) {
    return this.#oneByOne(() => this.#reach(goal));
  }

  /**
   * Repeats the change on the newest list until it is there. Whether an earlier try worked does not
   * matter, even if its answer got lost: `goal` looks at the list itself.
   */
  async #reach(
    goal: (roster: Roster) => { needsInbox: true } | Change | null,
  ): Promise<Result<Signed | null, DeviceError>> {
    const { clock } = this.#ports;
    const deadline = clock.now() + PATIENCE_MS;
    if (goal(this.#store.state.roster.roster) === null) return ok(null);
    if (!this.#connection.isReady) return err("offline");
    let last: Signed | null = null;
    while (clock.now() < deadline) {
      if (!(await this.#untilReady(deadline))) return err("offline");
      const current = this.#store.state.roster;
      const wanted = goal(current.roster);
      if (wanted === null) return ok(last);
      const next = await this.#sign(current, wanted);
      if (!next.ok) return next;
      last = next.value;
      const answer = await this.#send(last, "needsInbox" in wanted ? {} : wanted, deadline);
      if (answer === "DEVICE_LIMIT") return err("too-many-devices");
      if (answer === "ROSTER_INVALID") return err("refused");
      // The other change should be here already. If not, a new connection brings it.
      if (answer === "REVISION_CONFLICT" && this.#store.state.roster === current) {
        this.#connection.drop();
      }
    }
    return goal(this.#store.state.roster.roster) === null ? ok(last) : err("offline");
  }

  async #sign(
    current: VerifiedRoster,
    wanted: { needsInbox: true } | Change,
  ): Promise<Result<Signed, DeviceError>> {
    const epoch = this.#store.epoch;
    if (!epoch) return err("refused");
    const signer = { id: this.#store.state.deviceId, keys: this.keys };
    const { rotate = false, ...change }: Change = "needsInbox" in wanted ? {} : wanted;
    const key = rotate ? nextSpaceKey(epoch.key) : epoch.key;
    // The shortcut needs a new key pair as well, because the removed device knows the old one.
    const needsInbox = "needsInbox" in wanted || (rotate && current.roster.inbox !== null);
    const inbox = needsInbox ? { inbox: await createInbox(key) } : {};
    const roster = await changeRoster(current, { ...change, ...inbox }, key, signer);
    if (roster.ok) return ok({ roster: roster.value, key });
    return err(roster.error === "invalid-devices" ? "too-many-devices" : "refused");
  }

  async #send({ roster, key }: Signed, change: Change, deadline: number): Promise<Answer> {
    const needsSealing = change.devices || change.recovery || change.rotate;
    const sealed = needsSealing ? await sealForAll(roster.roster, key) : ok([]);
    if (!sealed.ok) return "ROSTER_INVALID";
    if (!this.#connection.isReady) return "lost";
    const answer = this.#nextAnswer(deadline);
    const envelopes = sealed.value;
    this.#connection.send({ type: "roster.put", roster: roster.signed, envelopes });
    return answer;
  }

  #nextAnswer(deadline: number): Promise<Answer> {
    const { clock } = this.#ports;
    return new Promise((resolve) => {
      const cancel = clock.schedule(deadline - clock.now(), () => this.#settle("lost"));
      this.#answer = (answer) => {
        cancel();
        resolve(answer);
      };
    });
  }

  #untilReady(deadline: number): Promise<boolean> {
    if (this.#connection.isReady) return Promise.resolve(true);
    const { clock } = this.#ports;
    return new Promise((resolve) => {
      const finish = (isReady: boolean) => {
        cancel();
        unsubscribe();
        resolve(isReady);
      };
      const cancel = clock.schedule(deadline - clock.now(), () => finish(false));
      const unsubscribe = this.#connection.state.subscribe(() => {
        if (this.#connection.isReady) finish(true);
        else if (this.#connection.state.get().step === "stopped") finish(false);
      });
    });
  }
}
