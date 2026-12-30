import { err, ok, type Result } from "@sharely/core";
import { createRecoveryCode, createRecoveryKeys, sealRecovery } from "@sharely/crypto";
import type { DeviceError, Devices } from "./devices.ts";
import { createComputed, type Observable } from "./observable.ts";
import { type ClientPorts, type StorageFailure, storageFailure } from "./ports.ts";
import type { HttpError, RelayHttp } from "./relay-http.ts";
import type { Store } from "./store.ts";

export type RecoveryState =
  | "off"
  /** Making a code was interrupted here, so nobody has seen one that works. */
  | "unfinished"
  | "on";

export type RecoveryError = DeviceError | StorageFailure;

const PATIENCE_MS = 30_000;
const PAUSE_MS = 1_000;
const WORTH_REPEATING: readonly HttpError["code"][] = ["OFFLINE", "UNAVAILABLE", "RATE_LIMITED"];

/** The code that lets a new device in when all others are lost. */
export class Recovery {
  readonly state: Observable<RecoveryState>;
  readonly #ports: ClientPorts;
  readonly #store: Store;
  readonly #http: RelayHttp;
  readonly #devices: Devices;

  constructor(ports: ClientPorts, store: Store, http: RelayHttp, devices: Devices) {
    this.#ports = ports;
    this.#store = store;
    this.#http = http;
    this.#devices = devices;
    const state = createComputed((): RecoveryState => {
      const current = this.#current;
      if (current === null) return "off";
      return store.state.unfinishedRecovery.includes(current) ? "unfinished" : "on";
    });
    store.rosterChanges.subscribe(state.invalidate);
    this.state = state;
  }

  get #current(): string | null {
    return this.#store.state.roster.roster.recovery?.signKey ?? null;
  }

  /**
   * Makes a code and ends the one before it. The code is returned only once the relay has what
   * belongs to it, and is kept nowhere.
   */
  async create(): Promise<Result<string, RecoveryError>> {
    const { keys, publicKeys } = await createRecoveryKeys();
    const { signKey } = publicKeys;
    // Saved first: between the two steps below, the app can end.
    const before = this.state.get() === "unfinished" && this.#current;
    const noted = await this.#setUnfinished(before ? [signKey, before] : [signKey]);
    if (!noted.ok) return noted;
    const changed = await this.#devices.setRecovery(publicKeys);
    if (!changed.ok) return changed;
    const anchor = this.#store.state.roster;
    // Another device can have made its own code in the meantime.
    if (anchor.roster.recovery?.signKey !== signKey) return err("refused");
    const code = createRecoveryCode();
    const sealed = await sealRecovery(code, keys, anchor);
    if (!sealed.ok) return err("refused");
    const body = JSON.stringify({ ...sealed.value, anchorRevision: anchor.roster.revision });
    const stored = await this.#upload(anchor.roster.spaceId, body);
    if (!stored.ok) return stored;
    // If this fails, the code works all the same. The screen then asks for another one.
    await this.#setUnfinished([]);
    return ok(code);
  }

  /** Ends the code. Nobody can come back with it. */
  async remove(): Promise<Result<void, RecoveryError>> {
    const changed = await this.#devices.setRecovery(null);
    return changed.ok ? ok(undefined) : changed;
  }

  /** The same request can be sent twice, so a lost answer does no harm. */
  async #upload(spaceId: string, body: string): Promise<Result<void, DeviceError>> {
    const { clock } = this.#ports;
    const deadline = clock.now() + PATIENCE_MS;
    const request = { method: "PUT", path: `/v1/spaces/${spaceId}/recovery`, body } as const;
    while (true) {
      const answer = await this.#http.request(request);
      if (answer.ok) return ok(undefined);
      if (!WORTH_REPEATING.includes(answer.error.code)) return err("refused");
      if (clock.now() + PAUSE_MS > deadline) return err("offline");
      await new Promise<void>((resolve) => clock.schedule(PAUSE_MS, resolve));
    }
  }

  async #setUnfinished(signKeys: readonly string[]): Promise<Result<void, StorageFailure>> {
    const saved = await this.#store.commit((transaction) =>
      transaction.setUnfinishedRecovery(signKeys),
    );
    return saved.ok ? saved : err(storageFailure(saved.error));
  }
}
