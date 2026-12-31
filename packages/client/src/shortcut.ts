import { err, ok, type Result } from "@sharely/core";
import { inboxTokenResponse, inboxTokensResponse } from "@sharely/protocol";
import type { DeviceError, Devices } from "./devices.ts";
import { createComputed, type Observable } from "./observable.ts";
import type { HttpError, RelayHttp } from "./relay-http.ts";
import type { Store } from "./store.ts";

/**
 * The iPhone shortcut. It has a token that can only send, and the relay seals what it brings with a
 * key from the list of devices. See docs/architecture/security.md.
 */
export class Shortcut {
  readonly isOn: Observable<boolean>;
  readonly #store: Store;
  readonly #http: RelayHttp;
  readonly #devices: Devices;

  constructor(store: Store, http: RelayHttp, devices: Devices) {
    this.#store = store;
    this.#http = http;
    this.#devices = devices;
    const isOn = createComputed(() => store.state.roster.roster.inbox !== null);
    store.rosterChanges.subscribe(isOn.invalidate);
    this.isOn = isOn;
  }

  /** Turns it on if needed. Ends the earlier token of this device, and returns the new one once. */
  async createToken(): Promise<Result<string, DeviceError>> {
    const changed = await this.#devices.setShortcut(true);
    if (!changed.ok) return changed;
    const self = this.#store.state.deviceId;
    const ended = await this.#endTokens((createdBy) => createdBy === self);
    if (!ended.ok) return ended;
    const path = this.#path;
    const created = await this.#http.json({ method: "POST", path }, inboxTokenResponse);
    return created.ok ? ok(created.value.token) : err(failureOf(created.error));
  }

  /** Ends every token of the space first, so that none works again after the next `createToken`. */
  async turnOff(): Promise<Result<void, DeviceError>> {
    const ended = await this.#endTokens(() => true);
    if (!ended.ok) return ended;
    const changed = await this.#devices.setShortcut(false);
    return changed.ok ? ok(undefined) : changed;
  }

  get #path() {
    return `/v1/spaces/${this.#store.state.roster.roster.spaceId}/inbox-tokens`;
  }

  async #endTokens(isMeant: (createdBy: string) => boolean): Promise<Result<void, DeviceError>> {
    const listed = await this.#http.json({ method: "GET", path: this.#path }, inboxTokensResponse);
    if (!listed.ok) return err(failureOf(listed.error));
    for (const { tokenId, createdBy } of listed.value.tokens) {
      if (!isMeant(createdBy)) continue;
      const path = `${this.#path}/${tokenId}`;
      const removed = await this.#http.request({ method: "DELETE", path });
      if (!removed.ok) return err(failureOf(removed.error));
    }
    return ok(undefined);
  }
}

const failureOf = ({ code }: HttpError): DeviceError =>
  code === "OFFLINE" || code === "UNAVAILABLE" ? "offline" : "refused";
