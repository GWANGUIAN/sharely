import type { PushAddress, PushMessage } from "@sharely/protocol";
import { log, logError } from "../log.ts";
import { FcmSender, parseServiceAccount } from "../push/fcm.ts";
import type { PushResult, TokenCache } from "../push/push-sender.ts";
import { parseVapidKey, WebPushSender } from "../push/web-push.ts";
import type { SpaceContext } from "./context.ts";
import type { SpaceItems } from "./items.ts";
import type { QueuedPush } from "./store.ts";

/** Whatever arrives this soon after a push goes into one more, not into one each. */
const BUNDLE_MS = 5_000;
/** An attempt that has not ended by then was cut off. */
const LEASE_MS = 60_000;
const FIRST_RETRY_MS = 10_000;
/** The last one comes about 20 minutes after the first. Then the device hears of it when it opens. */
const MAX_ATTEMPTS = 8;

/** 10 seconds, 20, 40 and so on, and up to half of that more, so that not everyone comes back at once. */
export const retryDelay = (attempts: number, random: number) =>
  FIRST_RETRY_MS * 2 ** (attempts - 1) * (1 + random / 2);

/** Wakes the devices of one space that are not connected. The plan is stored, and the alarm runs it. */
export class SpacePush {
  readonly #space: SpaceContext;
  readonly #fcm: FcmSender | null;
  readonly #webPush: WebPushSender | null;

  constructor(space: SpaceContext) {
    this.#space = space;
    const { env, store, now } = space;
    const tokens: TokenCache = {
      read: (name) => store.pushToken(name),
      write: (name, token) => store.putPushToken(name, token),
    };
    const account = parseServiceAccount(env.FCM_SERVICE_ACCOUNT);
    const key = parseVapidKey(env.VAPID_PRIVATE_KEY);
    this.#fcm = account && new FcmSender(account, tokens, now);
    this.#webPush = key && new WebPushSender(key, tokens, now);
  }

  /** An item has arrived for these devices. */
  announce(seq: number, deviceIds: readonly string[]) {
    const { store, connections, now, pushAt } = this.#space;
    for (const { deviceId, sentAt } of store.pushTimes()) {
      if (!deviceIds.includes(deviceId)) continue;
      // A connected device usually confirms at once, and then nothing is left to push.
      const trustedUntil = connections.trustedUntil(deviceId, now());
      store.queuePush(deviceId, seq, trustedUntil ?? Math.max(now(), sentAt + BUNDLE_MS));
    }
    const next = store.nextPush();
    if (next !== null) pushAt(next);
  }

  /** Sends what is due. Never throws because of a push service. */
  async run(items: SpaceItems): Promise<void> {
    const { store, now } = this.#space;
    await Promise.all(store.duePushes(now()).map((push) => this.#attempt(push, items)));
  }

  async #attempt(push: QueuedPush, items: SpaceItems) {
    const { store, connections, now } = this.#space;
    const { deviceId } = push;
    const address = store.pushAddress(deviceId);
    const item = items.newestWaiting(deviceId, push.firstSeq);
    if (!address || !item || connections.trustedUntil(deviceId, now()) !== null) {
      return store.finishPush(push, now());
    }
    const startedAt = now();
    store.startPush(deviceId, startedAt, startedAt + LEASE_MS);
    const ttlSeconds = Math.max(1, Math.floor((item.expiresAt - startedAt) / 1000));
    const result = await this.#send(address, { v: "1", itemId: item.itemId }, { ttlSeconds });

    const attempt = push.attempts + 1;
    log("push", {
      service: address.kind,
      result: result.kind,
      code: "code" in result ? result.code : null,
      attempt,
      ms: now() - startedAt,
    });
    if (result.kind === "gone") store.forgetPushAddress(deviceId, address);
    if (result.kind === "retry" && attempt < MAX_ATTEMPTS) {
      const delay = Math.max(retryDelay(attempt, Math.random()), result.afterMs ?? 0);
      return store.retryPush(deviceId, now() + delay);
    }
    store.finishPush(push, now() + BUNDLE_MS);
  }

  async #send(
    address: PushAddress,
    message: PushMessage,
    options: { ttlSeconds: number },
  ): Promise<PushResult> {
    try {
      const sent =
        address.kind === "fcm"
          ? await this.#fcm?.send(address, message, options)
          : await this.#webPush?.send(address, message, options);
      return sent ?? { kind: "failed", code: "NO_SECRET" };
    } catch (error) {
      // Such as a private key that cannot be read. It must not stop the alarm, which also cleans up.
      logError("push.failed", error, { service: address.kind });
      return { kind: "failed", code: "UNEXPECTED" };
    }
  }
}
