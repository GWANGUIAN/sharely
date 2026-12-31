import { DurableObject } from "cloudflare:workers";
import { RECOVERY_SIGNER, signKeyOf } from "@sharely/core";
import {
  authBytes,
  type ClientMessage,
  type CreateBlobRequest,
  type FindRecoveryResponse,
  type KeyEnvelope,
  MINIMUM_VERSION,
  type ProtocolError,
  type PushAddress,
  parseClientMessage,
  protocolError,
  type SignedRoster,
} from "@sharely/protocol";
import { deleteBlobs } from "../blob-storage.ts";
import { replyToClose } from "../close-reply.ts";
import { CLOSE, limitsOf, TOKEN_MS } from "../config.ts";
import { logError } from "../log.ts";
import { OpeningTimers } from "../opening-timers.ts";
import { fail, type Outcome } from "../outcome.ts";
import { forgetSpace } from "../repositories/spaces.ts";
import { randomToken } from "../security/hash.ts";
import { checkNewSpace } from "../security/roster-check.ts";
import { createSessionToken } from "../security/session-token.ts";
import { isSignedBy } from "../security/signature.ts";
import { Connections } from "./connections.ts";
import type { SpaceContext } from "./context.ts";
import { SpaceDevices } from "./devices.ts";
import { SpaceFiles } from "./files.ts";
import { SpaceInbox } from "./inbox.ts";
import { SpaceItems } from "./items.ts";
import { SpacePush } from "./push.ts";
import { SpaceStore } from "./store.ts";

const MAX_MESSAGE_LENGTH = 512 * 1024;
const MAX_UNREADY = 20;
const HOUR = 60 * 60 * 1000;

/** The item that an error is about. */
const refOf = (message: ClientMessage | { type: "unknown" }) => {
  if (message.type === "item.put") return message.item.itemId;
  return message.type === "item.delete" ? message.itemId : undefined;
};

/** One space: its devices, their connections and what waits for them. */
export class SpaceObject extends DurableObject<Env> {
  readonly #store: SpaceStore;
  readonly #connections: Connections;
  readonly #items: SpaceItems;
  readonly #files: SpaceFiles;
  readonly #inbox: SpaceInbox;
  readonly #devices: SpaceDevices;
  readonly #push: SpacePush;
  readonly #space: SpaceContext;
  readonly #opening = new OpeningTimers();
  /** One after another. Otherwise a later time could replace an earlier one. */
  #planning: Promise<unknown> = Promise.resolve();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Answered without waking this object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    this.#store = new SpaceStore(ctx.storage);
    this.#connections = new Connections(ctx);
    this.#space = {
      store: this.#store,
      connections: this.#connections,
      env,
      limits: limitsOf(env),
      now: Date.now,
      waitUntil: (work) => ctx.waitUntil(work),
      wakeAt: (time) => this.#wakeAt(time),
      pushAt: (time) => this.#planAlarm(time),
    };
    this.#push = new SpacePush(this.#space);
    this.#items = new SpaceItems(this.#space, this.#push);
    this.#files = new SpaceFiles(this.#space);
    this.#inbox = new SpaceInbox(this.#space, this.#files, this.#items);
    this.#devices = new SpaceDevices(this.#space, this.#items);
  }

  // Called by the Worker, which has checked the token but not whether the device is still here

  async create(
    spaceId: string,
    signed: SignedRoster,
    envelopes: KeyEnvelope[],
  ): Promise<Outcome<void>> {
    const first = await checkNewSpace(signed, envelopes);
    if (!first.ok) return first;
    if (this.#store.hasSchema()) {
      const [stored] = this.#store.rostersAfter(0);
      // The answer to the same request got lost.
      return this.#store.exists() && stored?.body === signed.body
        ? { ok: true, value: undefined }
        : fail("ROSTER_INVALID");
    }
    this.#store.create(spaceId, first.value, signed, envelopes);
    return { ok: true, value: undefined };
  }

  /** Whether this device may let another one in. */
  checkRoom(deviceId: string): Outcome<void> {
    if (!this.#devices.isActive(deviceId)) return fail("DEVICE_REVOKED");
    return this.#store.current().roster.devices.length < this.#space.limits.devices
      ? { ok: true, value: undefined }
      : fail("DEVICE_LIMIT");
  }

  async startBlob(deviceId: string, request: CreateBlobRequest) {
    if (!this.#devices.isActive(deviceId)) return fail("DEVICE_REVOKED");
    return this.#files.start(deviceId, request);
  }

  blobStatus(deviceId: string, blobId: string) {
    if (!this.#devices.isActive(deviceId)) return fail("DEVICE_REVOKED");
    return this.#files.status(deviceId, blobId);
  }

  expectChunk(deviceId: string, blobId: string, index: number): Outcome<number> {
    if (!this.#devices.isActive(deviceId)) return fail("DEVICE_REVOKED");
    return this.#files.expectChunk(deviceId, blobId, index);
  }

  confirmChunk(deviceId: string, blobId: string, index: number): boolean {
    return this.#devices.isActive(deviceId) && this.#files.confirmChunk(deviceId, blobId, index);
  }

  allowDownload(deviceId: string, blobId: string, index: number): Outcome<void> {
    if (!this.#devices.isActive(deviceId)) return fail("DEVICE_REVOKED");
    return this.#files.allowDownload(blobId, index);
  }

  cancelBlob(deviceId: string, blobId: string): Outcome<void> {
    if (!this.#devices.isActive(deviceId)) return fail("DEVICE_REVOKED");
    this.#files.cancel(deviceId, blobId);
    return { ok: true, value: undefined };
  }

  /** Whether a recovery bundle that starts at this roster can work. */
  checkRecovery(deviceId: string, anchorRevision: number): Outcome<void> {
    if (!this.#devices.isActive(deviceId)) return fail("DEVICE_REVOKED");
    const { recovery } = this.#store.current().roster;
    // Another device may have replaced the code since. Its bundle must not be overwritten.
    const isUsable =
      recovery !== null && this.#store.recoveryKeyOf(anchorRevision) === recovery.signKey;
    return isUsable ? { ok: true, value: undefined } : fail("ROSTER_INVALID");
  }

  /** The caller has shown that it knows the recovery code. */
  readRecovery(
    anchorRevision: number,
  ): Outcome<Pick<FindRecoveryResponse, "rosters" | "envelope">> {
    if (!this.#store.exists()) return fail("SPACE_NOT_FOUND");
    const { epoch } = this.#store.current().roster;
    const [envelope] = this.#store.envelopesFor(RECOVERY_SIGNER, epoch - 1);
    return {
      ok: true,
      value: {
        rosters: this.#store.rostersAfter(anchorRevision),
        envelope: envelope ? { ...envelope, recipientId: RECOVERY_SIGNER } : null,
      },
    };
  }

  async recover(signed: SignedRoster, envelopes: KeyEnvelope[]): Promise<Outcome<void>> {
    if (!this.#store.exists()) return fail("SPACE_NOT_FOUND");
    return this.#devices.changeRoster(RECOVERY_SIGNER, signed, envelopes);
  }

  async createInboxToken(deviceId: string) {
    if (!this.#devices.isActive(deviceId)) return fail("DEVICE_REVOKED");
    return this.#inbox.createToken(String(this.#store.getState("space_id")), deviceId);
  }

  inboxTokens(deviceId: string) {
    if (!this.#devices.isActive(deviceId)) return fail("DEVICE_REVOKED");
    return { ok: true as const, value: { tokens: this.#store.inboxTokens() } };
  }

  removeInboxToken(deviceId: string, tokenId: string): Outcome<void> {
    if (!this.#devices.isActive(deviceId)) return fail("DEVICE_REVOKED");
    this.#store.removeInboxToken(tokenId);
    return { ok: true, value: undefined };
  }

  putPushAddress(deviceId: string, address: PushAddress): Outcome<void> {
    if (!this.#devices.isActive(deviceId)) return fail("DEVICE_REVOKED");
    this.#store.putPushAddress(deviceId, address);
    return { ok: true, value: undefined };
  }

  removePushAddress(deviceId: string): Outcome<void> {
    if (!this.#devices.isActive(deviceId)) return fail("DEVICE_REVOKED");
    this.#store.removePushAddress(deviceId);
    return { ok: true, value: undefined };
  }

  async receiveInbox(secret: string, mime: string, body: ReadableStream<Uint8Array>) {
    if (!this.#store.exists()) return fail("UNAUTHORIZED");
    return this.#inbox.receive(secret, mime, body);
  }

  // Connections

  override async fetch(): Promise<Response> {
    if (this.#connections.countUnready() >= MAX_UNREADY) {
      return Response.json(protocolError("RATE_LIMITED"), { status: 429 });
    }
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    if (!this.#store.exists()) {
      // Not a 404, which looks like a broken network: a web page never gets to see the status.
      this.#connections.close(server, CLOSE.refused, protocolError("SPACE_NOT_FOUND"));
      return new Response(null, { status: 101, webSocket: client });
    }
    const challenge = randomToken();
    this.#connections.setState(server, { step: "challenged", challenge });
    this.#connections.send(server, {
      type: "auth.challenge",
      challenge,
      minimumVersion: MINIMUM_VERSION,
    });
    this.#opening.start(server, () =>
      this.#connections.close(server, CLOSE.tooSlow, protocolError("UNAUTHORIZED")),
    );
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(socket: WebSocket, text: string | ArrayBuffer): Promise<void> {
    try {
      const error = await this.#receive(socket, text);
      if (error) this.#connections.fail(socket, error);
    } catch (error) {
      logError("space.message_failed", error);
      this.#connections.fail(socket, protocolError("UNAVAILABLE"));
    }
  }

  override webSocketClose(socket: WebSocket): void {
    replyToClose(socket);
    this.#opening.stop(socket);
    const state = this.#connections.stateOf(socket);
    this.#connections.setState(socket, { step: "closed" });
    if (state.step === "ready") this.#devices.announcePresence();
  }

  override webSocketError(socket: WebSocket): void {
    this.webSocketClose(socket);
  }

  async #receive(socket: WebSocket, text: string | ArrayBuffer): Promise<ProtocolError | null> {
    const state = this.#connections.stateOf(socket);
    if (state.step === "closed") return null; // Sent before the device heard that it was closed.
    if (typeof text !== "string" || text.length > MAX_MESSAGE_LENGTH) {
      this.#connections.close(socket, CLOSE.invalid, protocolError("INVALID_MESSAGE"));
      return null;
    }
    const message = parseClientMessage(text);
    if (!message.ok) {
      const isFatal = state.step !== "ready" || message.error.code === "UPGRADE_REQUIRED";
      if (!isFatal) return message.error;
      this.#connections.close(socket, CLOSE.invalid, message.error);
      return null;
    }
    if (state.step === "ready") {
      this.#connections.heard(socket, state.deviceId, Date.now());
      const retryAfterMs = this.#connections.waitFor(socket, Date.now());
      if (retryAfterMs > 0) {
        return protocolError("RATE_LIMITED", { retryAfterMs, ref: refOf(message.value) });
      }
      return this.#handle(socket, state.deviceId, message.value);
    }
    this.#opening.stop(socket);
    if (state.step !== "challenged" || message.value.type !== "auth") {
      this.#connections.close(socket, CLOSE.refused, protocolError("UNAUTHORIZED"));
      return null;
    }
    await this.#authenticate(socket, state.challenge, message.value);
    return null;
  }

  async #authenticate(
    socket: WebSocket,
    challenge: string,
    { spaceId, deviceId, signature }: Extract<ClientMessage, { type: "auth" }>,
  ) {
    this.#connections.setState(socket, { step: "checking" });
    const refuse = (error: ProtocolError) => this.#connections.close(socket, CLOSE.refused, error);
    const signKey = this.#store.exists() ? signKeyOf(this.#store.current().roster, deviceId) : null;
    if (spaceId !== this.#store.getState("space_id")) return refuse(protocolError("UNAUTHORIZED"));
    // Someone who knows both IDs learns only that this device is not here any more.
    if (signKey === null) return refuse(protocolError("DEVICE_REVOKED"));
    const signed = authBytes({ audience: this.env.AUDIENCE, spaceId, deviceId, challenge });
    if (!(await isSignedBy(signKey, signature, signed))) {
      return refuse(protocolError("UNAUTHORIZED"));
    }
    const access = await this.#createAccess(spaceId, deviceId);
    // Checked last, because the space may have changed in between.
    if (!this.#devices.isActive(deviceId)) return refuse(protocolError("DEVICE_REVOKED"));

    // The old connection of a phone that changed networks can stay half open for minutes.
    this.#connections.closeDevice(deviceId, CLOSE.replaced);
    this.#connections.heard(socket, deviceId, Date.now());
    this.#connections.send(socket, {
      type: "auth.ok",
      seq: this.#store.lastSeq(),
      revision: this.#store.current().roster.revision,
      ...access,
      left: this.#store.leftDevices(),
    });
    this.#devices.announcePresence();
  }

  async #createAccess(spaceId: string, deviceId: string) {
    const tokenExpiresAt = Date.now() + TOKEN_MS;
    const session = { spaceId, deviceId };
    const token = await createSessionToken(this.env.SESSION_SIGNING_KEY, session, tokenExpiresAt);
    return { token, tokenExpiresAt };
  }

  async #handle(
    socket: WebSocket,
    deviceId: string,
    message: ClientMessage | { type: "unknown" },
  ): Promise<ProtocolError | null> {
    switch (message.type) {
      case "sync.request": {
        const { afterSeq, afterRevision } = message;
        this.#connections.send(socket, this.#items.sync(deviceId, afterSeq, afterRevision));
        return null;
      }
      case "item.put": {
        const stored = this.#items.put(deviceId, message.item);
        if (!stored.ok) return stored.error;
        this.#connections.send(socket, stored.value);
        return null;
      }
      case "item.ack":
        this.#items.acknowledge(deviceId, message.itemIds);
        return null;
      case "item.delete": {
        const deleted = this.#items.delete(message.itemId);
        if (!deleted.ok) return deleted.error;
        if (deleted.value.isNews) this.#connections.broadcast(deleted.value.message);
        else this.#connections.send(socket, deleted.value.message);
        return null;
      }
      case "roster.put": {
        const changed = await this.#devices.changeRoster(
          deviceId,
          message.roster,
          message.envelopes,
        );
        return changed.ok ? null : changed.error;
      }
      case "device.leave":
        await this.#leave(deviceId);
        return null;
      case "token.request": {
        const spaceId = String(this.#store.getState("space_id"));
        const access = await this.#createAccess(spaceId, deviceId);
        this.#connections.send(socket, { type: "token.new", ...access });
        return null;
      }
      case "auth":
        return protocolError("INVALID_MESSAGE");
      case "unknown":
        return null;
    }
  }

  // Leaving

  async #leave(deviceId: string) {
    this.#store.markLeft(deviceId);
    this.#connections.closeDevice(deviceId, CLOSE.done);
    if (this.#store.activeDevices().length === 0) return this.#deleteSpace();
    this.#items.finishReceived();
    const deviceIds = this.#store.leftDevices();
    this.#connections.broadcast({ type: "device.left", deviceIds });
    this.#devices.announcePresence();
  }

  // Cleaning up

  /** The alarm does the work, because it is repeated until it succeeds. */
  async #deleteSpace() {
    this.#store.setState("deleting", 1);
    this.#connections.closeAll(protocolError("SPACE_NOT_FOUND"));
    await this.ctx.storage.setAlarm(Date.now());
  }

  #wakeAt(time: number) {
    // Expiry may be up to an hour late: nobody gets an expired item, and each alarm costs a write.
    this.#planAlarm(time <= Date.now() ? time : Math.ceil(time / HOUR) * HOUR);
  }

  /** An object has one alarm, so the earliest time wins. The alarm then plans the next one. */
  #planAlarm(at: number) {
    const plan = this.#planning.then(async () => {
      const planned = await this.ctx.storage.getAlarm();
      if (planned === null || planned > at) await this.ctx.storage.setAlarm(at);
    });
    this.#planning = plan.catch(() => undefined); // `plan` itself still fails below.
    this.ctx.waitUntil(plan);
  }

  override async alarm(): Promise<void> {
    if (!this.#store.hasSchema()) return;
    const spaceId = String(this.#store.getState("space_id"));
    const now = Date.now();
    if (this.#store.getState("deleting") !== null) {
      await deleteBlobs(this.env.BLOBS, spaceId, this.#store.blobs());
      await forgetSpace(this.env.DB, spaceId, now);
      await this.ctx.storage.deleteAll();
      return;
    }
    // First, because someone is waiting for them.
    await this.#push.run(this.#items);
    const nextPush = this.#store.nextPush();
    if (nextPush !== null) this.#planAlarm(nextPush);
    if ((this.#store.nextPurge() ?? Number.POSITIVE_INFINITY) <= now) {
      await this.#files.purge(spaceId, now);
      this.#store.purgeItems(now);
    }
    const nextPurge = this.#store.nextPurge();
    if (nextPurge !== null) this.#wakeAt(nextPurge);
    await this.#planning;
  }
}
