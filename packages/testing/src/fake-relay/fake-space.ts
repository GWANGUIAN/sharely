import {
  chunkCount,
  type Limits,
  RECOVERY_SIGNER,
  type Result,
  type Roster,
  signKeyOf,
} from "@sharely/core";
import { type VerifiedRoster, verifyRosterChange, verifySignature } from "@sharely/crypto";
import {
  authBytes,
  type Bytes,
  type ClientMessage,
  createId,
  type EncryptedItem,
  type ErrorCode,
  type FindRecoveryResponse,
  type InboxItem,
  type InboxTokensResponse,
  type KeyEnvelope,
  type ProtocolError,
  type PushAddress,
  type PutRecoveryRequest,
  parseClientMessage,
  protocolError,
  type SignedRoster,
  toBase64Url,
} from "@sharely/protocol";
import type { FakeConnection } from "./connection.ts";
import { FakeItems } from "./fake-items.ts";

const BURST = 300;
const PER_SECOND = 20;
const TOKEN_MS = 60 * 60 * 1000;
const MAX_SHORTCUT_TOKENS = 5;

export type Outcome<Value> = Result<Value, ProtocolError>;
export const fail = (code: ErrorCode, ref?: string): Outcome<never> => ({
  ok: false,
  error: protocolError(code, ref === undefined ? {} : { ref }),
});

export interface FakeBlob {
  uploaderId: string | null;
  size: number;
  itemId: string | null;
  purgeAt: number;
  chunks: Map<number, Bytes>;
}

export interface SpaceOptions {
  audience: string;
  limits: Limits;
  now: () => number;
  /** Nobody is left in the space. */
  onEmpty: () => void;
}

/** One space of the fake relay. Follows `apps/relay/src/space`, and the contract keeps it honest. */
export class FakeSpace {
  readonly options: SpaceOptions;
  readonly rosters: VerifiedRoster[];
  readonly blobs = new Map<string, FakeBlob>();
  /** Where devices asked to be woken, in the order in which they did. */
  readonly pushAddresses: PushAddress[] = [];
  readonly items: FakeItems;
  /** Tells whether a device that is still in the roster has left. */
  readonly left = new Set<string>();
  /** What the recovery code opens, under the value that finds it. */
  recovery: PutRecoveryRequest | null = null;
  /** What the iPhone shortcut proves itself with. */
  shortcutTokens: InboxTokensResponse["tokens"] = [];
  readonly #envelopes: KeyEnvelope[];
  readonly #ready = new Map<string, FakeConnection>();

  constructor(first: VerifiedRoster, envelopes: readonly KeyEnvelope[], options: SpaceOptions) {
    this.options = options;
    this.rosters = [first];
    this.#envelopes = [...envelopes];
    this.items = new FakeItems(this);
    this.items.addDevices(this.current);
  }

  get current(): Roster {
    const newest = this.rosters.at(-1);
    if (!newest) throw new Error("a space always has a roster");
    return newest.roster;
  }

  get online(): string[] {
    return [...this.#ready.keys()];
  }

  isActive(deviceId: string) {
    return !this.left.has(deviceId) && signKeyOf(this.current, deviceId) !== null;
  }

  activeDevices() {
    const ids = this.current.devices.map(({ deviceId }) => deviceId);
    return ids.filter((deviceId) => this.isActive(deviceId));
  }

  send(deviceId: string, message: Parameters<FakeConnection["send"]>[0]) {
    this.#ready.get(deviceId)?.send(message);
  }

  broadcast(message: Parameters<FakeConnection["send"]>[0], deviceIds = this.online) {
    for (const deviceId of deviceIds) this.send(deviceId, message);
  }

  // Connections

  /** Returns what handles the messages of this connection. */
  open(connection: FakeConnection) {
    const challenge = toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
    let deviceId: string | null = null;
    const budget = { left: BURST, at: this.options.now() };
    connection.send({ type: "auth.challenge", challenge, minimumVersion: 1 });

    const receive = async (text: string) => {
      const message = parseClientMessage(text);
      if (deviceId === null) {
        deviceId = await this.#authenticate(connection, challenge, message);
        return;
      }
      if (!message.ok) return connection.send({ type: "error", ...message.error });
      const now = this.options.now();
      budget.left = Math.min(BURST, budget.left + ((now - budget.at) / 1000) * PER_SECOND);
      budget.at = now;
      if (budget.left < 1) {
        const retryAfterMs = Math.ceil(((1 - budget.left) / PER_SECOND) * 1000);
        const ref = "item" in message.value ? message.value.item.itemId : undefined;
        const details = ref === undefined ? { retryAfterMs } : { retryAfterMs, ref };
        connection.send({ type: "error", ...protocolError("RATE_LIMITED", details) });
        return;
      }
      budget.left -= 1;
      const error = await this.#handle(connection, deviceId, message.value);
      if (error) connection.send({ type: "error", ...error });
    };
    const onClose = () => {
      if (deviceId === null || this.#ready.get(deviceId) !== connection) return;
      this.#ready.delete(deviceId);
      this.#announce();
    };
    return { receive, onClose };
  }

  async #authenticate(
    connection: FakeConnection,
    challenge: string,
    message: ReturnType<typeof parseClientMessage>,
  ): Promise<string | null> {
    const refuse = (code: ErrorCode) => {
      connection.close(4003, protocolError(code));
      return null;
    };
    if (!message.ok || message.value.type !== "auth") return refuse("UNAUTHORIZED");
    const { spaceId, deviceId, signature } = message.value;
    const signKey = signKeyOf(this.current, deviceId);
    if (signKey === null) return refuse("DEVICE_REVOKED");
    const { audience } = this.options;
    const signed = authBytes({ audience, spaceId, deviceId, challenge });
    if (!(await verifySignature(signKey, signature, signed))) return refuse("UNAUTHORIZED");
    if (!this.isActive(deviceId)) return refuse("DEVICE_REVOKED");
    this.#ready.get(deviceId)?.close(4001);
    this.#ready.set(deviceId, connection);
    connection.send({
      type: "auth.ok",
      seq: this.items.lastSeq,
      revision: this.current.revision,
      ...this.#createAccess(deviceId),
      left: [...this.left],
    });
    this.#announce();
    return deviceId;
  }

  #createAccess(deviceId: string) {
    const tokenExpiresAt = this.options.now() + TOKEN_MS;
    return { token: `${this.current.spaceId}/${deviceId}/${tokenExpiresAt}`, tokenExpiresAt };
  }

  #announce() {
    this.broadcast({ type: "presence", online: this.online });
  }

  async #handle(
    connection: FakeConnection,
    deviceId: string,
    message: ClientMessage | { type: "unknown" },
  ): Promise<ProtocolError | null> {
    switch (message.type) {
      case "sync.request": {
        const { afterSeq, afterRevision } = message;
        const epoch = this.rosters[afterRevision - 1]?.roster.epoch ?? 0;
        connection.send({
          type: "sync.batch",
          rosters: this.rosters.slice(afterRevision).map(({ signed }) => signed),
          envelopes: this.#envelopesFor(deviceId, epoch),
          ...this.items.after(deviceId, afterSeq),
        });
        return null;
      }
      case "item.put": {
        const stored = this.items.put(deviceId, message.item);
        if (!stored.ok) return stored.error;
        connection.send(stored.value);
        return null;
      }
      case "item.ack":
        this.items.acknowledge(deviceId, message.itemIds);
        return null;
      case "item.delete":
        this.items.delete(deviceId, message.itemId);
        return null;
      case "roster.put": {
        const changed = await this.changeRoster(deviceId, message.roster, message.envelopes);
        return changed.ok ? null : changed.error;
      }
      case "device.leave":
        this.#leave(deviceId);
        return null;
      case "token.request":
        connection.send({ type: "token.new", ...this.#createAccess(deviceId) });
        return null;
      case "auth":
        return protocolError("INVALID_MESSAGE");
      case "unknown":
        return null;
    }
  }

  /** Breaks the connection of a device, as when the relay restarts. */
  drop(deviceId: string, code = 1006) {
    this.#ready.get(deviceId)?.close(code);
    this.#ready.delete(deviceId);
  }

  // Devices

  #envelopesFor(recipientId: string, afterEpoch: number) {
    return this.#envelopes.filter(
      (envelope) => envelope.recipientId === recipientId && envelope.epoch > afterEpoch,
    );
  }

  async changeRoster(
    signerId: string,
    signed: SignedRoster,
    envelopes: readonly KeyEnvelope[],
  ): Promise<Outcome<void>> {
    const before = this.rosters.at(-1);
    if (!before) throw new Error("a space always has a roster");
    if (before.signed.body === signed.body) {
      this.send(signerId, { type: "roster.changed", roster: signed, envelope: null });
      return { ok: true, value: undefined };
    }
    const next = await verifyRosterChange(before, signed);
    if (!next.ok) {
      const isLate = next.error === "wrong-revision" || next.error === "wrong-previous";
      return fail(isLate ? "REVISION_CONFLICT" : "ROSTER_INVALID");
    }
    if (this.rosters.at(-1) !== before) return fail("REVISION_CONFLICT");
    const { roster } = next.value;
    const isNewKey = roster.epoch !== before.roster.epoch;
    const members = roster.devices.map(({ deviceId }) => deviceId);
    if (roster.recovery) members.push(RECOVERY_SIGNER);
    const sealedFor = new Set(envelopes.map(({ recipientId }) => recipientId));
    const needed = isNewKey
      ? members
      : roster.recovery && !before.roster.recovery
        ? [RECOVERY_SIGNER]
        : [];
    if (roster.signerId !== signerId || !needed.every((id) => sealedFor.has(id))) {
      return fail("ROSTER_INVALID");
    }

    this.rosters.push(next.value);
    this.#envelopes.push(...envelopes);
    this.items.addDevices(roster);
    if (roster.recovery?.signKey !== before.roster.recovery?.signKey) this.recovery = null;
    const removed = before.roster.devices
      .map(({ deviceId }) => deviceId)
      .filter((deviceId) => signKeyOf(roster, deviceId) === null);
    for (const deviceId of removed) {
      this.#ready.get(deviceId)?.close(4003, protocolError("DEVICE_REVOKED"));
      this.#ready.delete(deviceId);
      this.left.delete(deviceId);
    }
    for (const deviceId of this.online) {
      const [envelope] = isNewKey ? this.#envelopesFor(deviceId, before.roster.epoch) : [];
      this.send(deviceId, { type: "roster.changed", roster: signed, envelope: envelope ?? null });
    }
    if (removed.length > 0) {
      this.items.finishReceived();
      this.#announce();
    }
    return { ok: true, value: undefined };
  }

  putRecovery(recovery: PutRecoveryRequest): Outcome<void> {
    const anchor = this.rosters[recovery.anchorRevision - 1]?.roster.recovery;
    if (!anchor || anchor.signKey !== this.current.recovery?.signKey) return fail("ROSTER_INVALID");
    this.recovery = recovery;
    return { ok: true, value: undefined };
  }

  readRecovery({ bundle, anchorRevision }: PutRecoveryRequest): FindRecoveryResponse {
    const { spaceId, epoch } = this.current;
    const [envelope] = this.#envelopesFor(RECOVERY_SIGNER, epoch - 1);
    return {
      spaceId,
      bundle,
      rosters: this.rosters.slice(anchorRevision).map(({ signed }) => signed),
      envelope: envelope ? { ...envelope, recipientId: RECOVERY_SIGNER } : null,
    };
  }

  inboxTokens(method: string, createdBy: string, tokenId: string): Outcome<unknown> {
    if (method === "GET") return { ok: true, value: { tokens: this.shortcutTokens } };
    if (method === "DELETE") {
      this.shortcutTokens = this.shortcutTokens.filter((token) => token.tokenId !== tokenId);
      return { ok: true, value: undefined };
    }
    if (!this.current.inbox) return fail("INBOX_OFF");
    if (this.shortcutTokens.length >= MAX_SHORTCUT_TOKENS) return fail("QUOTA_EXCEEDED");
    const createdAt = this.options.now();
    const token = { tokenId: createId(createdAt), createdBy, createdAt };
    this.shortcutTokens = [...this.shortcutTokens, token];
    return { ok: true, value: { tokenId: token.tokenId, token: `secret-of-${token.tokenId}` } };
  }

  #leave(deviceId: string) {
    this.left.add(deviceId);
    this.#ready.get(deviceId)?.close(1000);
    this.#ready.delete(deviceId);
    if (this.activeDevices().length === 0) return this.options.onEmpty();
    this.items.finishReceived();
    this.broadcast({ type: "device.left", deviceIds: [...this.left] });
    this.#announce();
  }

  // Files

  startBlob(uploaderId: string | null, blobId: string, size: number): Outcome<FakeBlob> {
    const known = this.blobs.get(blobId);
    if (known) {
      const isSame = known.uploaderId === uploaderId && known.size === size;
      return isSame ? { ok: true, value: known } : fail("INVALID_MESSAGE");
    }
    const { limits, now } = this.options;
    if (size > limits.fileBytes) return fail("FILE_TOO_LARGE", blobId);
    const used = [...this.blobs.values()].reduce((sum, blob) => sum + blob.size, 0);
    if (used + size > limits.spaceBytes) return fail("QUOTA_EXCEEDED", blobId);
    const purgeAt = now() + limits.fileMs;
    const blob: FakeBlob = { uploaderId, size, itemId: null, purgeAt, chunks: new Map() };
    this.blobs.set(blobId, blob);
    return { ok: true, value: blob };
  }

  uploading(deviceId: string, blobId: string): FakeBlob | null {
    const blob = this.blobs.get(blobId);
    const isOpen = blob?.uploaderId === deviceId && blob.itemId === null;
    return isOpen && blob.purgeAt > this.options.now() ? blob : null;
  }

  isComplete = ({ chunks, size }: FakeBlob) => chunks.size === chunkCount(size);
}

export type StoredItem = EncryptedItem | InboxItem;
