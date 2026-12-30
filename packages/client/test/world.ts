import type { Limits } from "@sharely/core";
import {
  createFakeDatabase,
  createFakeFiles,
  createFakeLifecycle,
  createFakeSecureStore,
  type DatabasePort,
  type FakeDatabase,
  type FakeFiles,
  type FakeLifecycle,
  type SecureStorePort,
} from "@sharely/platform";
import {
  createFakeClock,
  createFaultyNetwork,
  createRandom,
  FAKE_REGISTRATION_KEY,
  type FakeClock,
  FakeRelay,
  type FaultyNetwork,
  unwrap,
} from "@sharely/testing";
import {
  type ClientPorts,
  createSpace,
  type Item,
  joinSpace,
  openClient,
  type Problem,
  type SharelyClient,
} from "../src/index.ts";

export interface World {
  clock: FakeClock;
  relay: FakeRelay;
  random: () => number;
  /** Runs the clock until this holds. */
  until(isDone: () => boolean, limitMs?: number): Promise<void>;
  /** Creates the space, or joins that of `host`. The device is connected afterwards. */
  device(name: string, host?: TestDevice): Promise<TestDevice>;
}

export function createWorld(seed = 1, limits?: Limits): World {
  const clock = createFakeClock(Date.UTC(2026, 11, 31));
  const relay = new FakeRelay(limits ? { clock, limits } : { clock });
  const random = createRandom(seed);
  const until: World["until"] = (isDone, limitMs) => clock.runUntil(isDone, limitMs);
  const world: World = {
    clock,
    relay,
    random,
    until,
    async device(name, host) {
      const device = new TestDevice(world);
      const identity = { name, kind: "windows" } as const;
      if (host) await device.join(host, identity);
      else {
        const request = { registrationKey: FAKE_REGISTRATION_KEY, device: identity };
        unwrap(await world.settle(createSpace(device.ports(), request)));
      }
      await device.open();
      await device.ready();
      return device;
    },
    settle: async (work) => {
      let isSettled = false;
      const watched = work.finally(() => {
        isSettled = true;
      });
      await until(() => isSettled);
      return watched;
    },
  };
  return world;
}

export interface World {
  /** Waits for something that needs the clock to move. */
  settle<Value>(work: Promise<Value>): Promise<Value>;
}

/** One device. Its storage outlives the app, which can crash and start again. */
export class TestDevice {
  readonly world: World;
  readonly database: FakeDatabase = createFakeDatabase();
  readonly secureStore: SecureStorePort = createFakeSecureStore();
  readonly files: FakeFiles = createFakeFiles();
  readonly problems: Problem[] = [];
  /** Every step of the connection of every start of the app. */
  readonly steps: string[] = [];
  lifecycle: FakeLifecycle = createFakeLifecycle();
  network: FaultyNetwork;
  #client: SharelyClient | null = null;
  #detach: () => void = () => undefined;

  constructor(world: World) {
    this.world = world;
    this.network = this.#createNetwork();
  }

  #createNetwork() {
    const { relay, clock, random } = this.world;
    return createFaultyNetwork(relay, { clock, random });
  }

  get client(): SharelyClient {
    if (!this.#client) throw new Error("the app is not running");
    return this.#client;
  }

  ports(database: DatabasePort = this.database): ClientPorts {
    const { secureStore, files, lifecycle, network, world } = this;
    const { clock, random, relay } = world;
    return {
      relay: { transport: network, audience: relay.audience },
      clock,
      random,
      database,
      secureStore,
      files,
      lifecycle,
      onProblem: (problem) => this.problems.push(problem),
    };
  }

  async join(host: TestDevice, device: { name: string; kind: "windows" }) {
    const { world } = this;
    const invitation = host.client.invite();
    await world.until(() => invitation.state.get().step === "showing");
    const showing = invitation.state.get();
    if (showing.step !== "showing") throw new Error("no invitation");
    const guest = joinSpace(this.ports(), { from: showing.link, device });
    await world.until(() => ["joined", "failed"].includes(guest.state.get().step));
    if (guest.state.get().step !== "joined") throw new Error(JSON.stringify(guest.state.get()));
    await world.until(() => invitation.state.get().step === "added");
  }

  /** Starts the app. */
  async open() {
    let isAlive = true;
    this.#detach = () => {
      isAlive = false;
    };
    const { database } = this;
    // After a crash, what the old app still does must not reach the storage.
    const never = new Promise<never>(() => undefined);
    const guarded: DatabasePort = {
      get: (key) => (isAlive ? database.get(key) : never),
      list: (prefix) => (isAlive ? database.list(prefix) : never),
      write: (writes) => (isAlive ? database.write(writes) : never),
    };
    this.#client = unwrap(await openClient(this.ports(guarded)));
    this.client.connection.subscribe(() => this.steps.push(this.client.connection.get().step));
    this.client.start();
  }

  /** Ends the app in the middle of whatever it is doing. */
  crash() {
    this.#detach();
    this.network.freeze();
    this.client.close();
    this.#client = null;
    this.lifecycle = createFakeLifecycle();
    this.network = this.#createNetwork();
  }

  async restart() {
    this.crash();
    await this.open();
  }

  ready = () => this.world.until(() => this.client.connection.get().step === "ready");

  get spaceId() {
    return this.client.spaceId;
  }

  get items(): readonly Item[] {
    return this.client.items.get();
  }

  /** What arrived, oldest first. */
  get received(): string[] {
    return this.items
      .filter(({ direction }) => direction === "received")
      .map(textOf)
      .reverse();
  }

  item(itemId: string): Item {
    const item = this.items.find((candidate) => candidate.itemId === itemId);
    if (!item) throw new Error("there is no such item");
    return item;
  }

  stepOf = (itemId: string) => this.items.find((item) => item.itemId === itemId)?.state.step;

  async send(text: string): Promise<string> {
    return unwrap(await this.client.sendText(text));
  }
}

export const textOf = ({ body }: Item): string => {
  if (body.kind === "text") return body.text;
  if (body.kind === "link") return body.url;
  return body.kind === "unknown" ? "?" : body.name;
};

/** Bytes that differ from chunk to chunk, so that mixed up parts show. */
export function patterned(size: number, seed = 0): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(size);
  for (let index = 0; index < size; index++) {
    bytes[index] = (index * 31 + (index >> 8) + (index >> 20) + seed) & 0xff;
  }
  return bytes;
}

/** `toEqual` takes seconds for megabytes. Returns the first difference, or null. */
export function firstDifference(a: Uint8Array | undefined, b: Uint8Array): number | null {
  if (a?.length !== b.length) return Math.min(a?.length ?? 0, b.length);
  for (let index = 0; index < b.length; index++) if (a[index] !== b[index]) return index;
  return null;
}
