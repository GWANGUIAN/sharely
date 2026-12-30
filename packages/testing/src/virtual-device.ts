import {
  CHUNK_BYTES,
  type Device,
  type DeviceKind,
  expiryOf,
  type Result,
  type Targets,
} from "@sharely/core";
import {
  changeRoster,
  createFile,
  createRoster,
  createSpaceKey,
  type DeviceKeys,
  generateDeviceKeys,
  nextSpaceKey,
  openChunk,
  openInboxItem,
  openItem,
  openSpaceKey,
  publicKeysOf,
  type RosterChange,
  type SpaceKey,
  sealChunk,
  sealForAll,
  sealItem,
  sign,
  type VerifiedRoster,
  verifyRosterChange,
} from "@sharely/crypto";
import type { TransportPort, TransportRequest } from "@sharely/platform";
import {
  authBytes,
  type Bytes,
  blobResponse,
  concatBytes,
  type EncryptedItem,
  type FileReference,
  fromUtf8,
  type InboxItem,
  type ItemContent,
  type KeyEnvelope,
  parseBody,
  parseServerMessage,
  protocolError,
  type ServerMessage,
  type SyncEvent,
  type UnknownContent,
} from "@sharely/protocol";
import { RelayChannel, RelayError } from "./relay-channel.ts";

export interface RelayAddress {
  transport: TransportPort;
  /** What devices sign to log in to this relay and no other. */
  audience: string;
}

/** Fails a test at the step that went wrong. */
export function unwrap<Value>(result: Result<Value, unknown>): Value {
  if (result.ok) return result.value;
  const { error } = result;
  throw new Error(typeof error === "string" ? error : JSON.stringify(error));
}

export async function requestJson<Body>(
  transport: TransportPort,
  request: TransportRequest,
  schema: Parameters<typeof parseBody<Body>>[0],
): Promise<Body> {
  return unwrap(parseBody(schema, await requestText(transport, request)));
}

export async function requestText(
  transport: TransportPort,
  request: TransportRequest,
): Promise<string> {
  return fromUtf8(await requestBytes(transport, request)) ?? "";
}

async function requestBytes(transport: TransportPort, request: TransportRequest): Promise<Bytes> {
  const { status, body } = unwrap(await transport.request(request));
  if (status < 300) return body;
  const { code } = JSON.parse(fromUtf8(body) ?? "{}");
  throw new RelayError(protocolError(code));
}

export async function createIdentity(name: string, kind: DeviceKind = "windows") {
  const keys = await generateDeviceKeys({ extractable: true });
  const deviceId = crypto.randomUUID();
  const device: Device = { deviceId, name, kind, ...(await publicKeysOf(keys)) };
  return { device, keys };
}

interface Membership {
  device: Device;
  keys: DeviceKeys;
  roster: VerifiedRoster;
  key: SpaceKey;
}

/**
 * A device without an app, for tests against a relay. It uses the real protocol and encryption, but
 * keeps everything in memory and does nothing on its own.
 */
export class VirtualDevice {
  readonly relay: RelayAddress;
  readonly device: Device;
  readonly keys: DeviceKeys;
  roster: VerifiedRoster;
  key: SpaceKey;
  token = "";
  /** The last number this device knows. */
  seq = 0;
  #channel: RelayChannel<ServerMessage> | null = null;

  constructor(relay: RelayAddress, { device, keys, roster, key }: Membership) {
    this.relay = relay;
    this.device = device;
    this.keys = keys;
    this.roster = roster;
    this.key = key;
  }

  static async createSpace(
    relay: RelayAddress,
    registrationKey: string,
    name = "first",
  ): Promise<VirtualDevice> {
    const { device, keys } = await createIdentity(name);
    const key = createSpaceKey(crypto.randomUUID());
    const roster = await createRoster(key, device, keys);
    const envelopes = unwrap(await sealForAll(roster.roster, key));
    const body = JSON.stringify({ registrationKey, roster: roster.signed, envelopes });
    await requestText(relay.transport, { method: "POST", path: "/v1/spaces", body });
    return new VirtualDevice(relay, { device, keys, roster, key });
  }

  get id() {
    return this.device.deviceId;
  }

  get spaceId() {
    return this.key.spaceId;
  }

  get channel(): RelayChannel<ServerMessage> {
    if (!this.#channel) throw new Error(`${this.device.name} is not connected`);
    return this.#channel;
  }

  /** Opens the connection and proves who this device is. */
  async connect(): Promise<Extract<ServerMessage, { type: "auth.ok" }>> {
    const { spaceId, id: deviceId } = this;
    const { transport, audience } = this.relay;
    const path = `/v1/spaces/${spaceId}/socket`;
    this.#channel = await RelayChannel.open(transport, path, parseServerMessage);
    const { challenge } = await this.channel.next("auth.challenge");
    const signature = await sign(this.keys, authBytes({ audience, spaceId, deviceId, challenge }));
    this.channel.send({ type: "auth", spaceId, deviceId, signature });
    const welcome = await this.channel.next("auth.ok");
    this.token = welcome.token;
    return welcome;
  }

  disconnect() {
    this.channel.close();
  }

  // Items

  async seal(content: ItemContent, options: { targets?: Targets; blobId?: string } = {}) {
    const { targets = "all", blobId = null } = options;
    const createdAt = Date.now();
    const itemId = crypto.randomUUID();
    const expiresAt = expiryOf({ createdAt, blobId });
    const item = { itemId, senderId: this.id, targets, createdAt, expiresAt, blobId };
    return unwrap(await sealItem(this.key, item, content));
  }

  /** Sends an item and waits until the relay has stored it. */
  async put(item: EncryptedItem): Promise<number> {
    this.channel.send({ type: "item.put", item });
    const stored = await this.channel.next("item.stored");
    return stored.seq;
  }

  async sendText(text: string, targets: Targets = "all"): Promise<EncryptedItem> {
    const item = await this.seal({ kind: "text", text }, { targets });
    await this.put(item);
    return item;
  }

  /** Opens the next item that arrives, and confirms it. */
  async receive() {
    const { seq, item } = await this.channel.next("item.new");
    this.seq = Math.max(this.seq, seq);
    const content = await this.open(item);
    this.channel.send({ type: "item.ack", itemIds: [item.itemId] });
    return { seq, item, content };
  }

  async open(item: EncryptedItem | InboxItem): Promise<ItemContent | UnknownContent> {
    if ("inboxKey" in item) {
      const { inbox } = this.roster.roster;
      if (!inbox) throw new Error("the shortcut is off");
      return unwrap(await openInboxItem(this.key, inbox, item, Date.now()));
    }
    return unwrap(await openItem(this.key, item, Date.now()));
  }

  /** Fetches everything that this device missed. */
  async sync(): Promise<SyncEvent[]> {
    const events: SyncEvent[] = [];
    for (let hasMore = true; hasMore; ) {
      const { revision } = this.roster.roster;
      this.channel.send({ type: "sync.request", afterSeq: this.seq, afterRevision: revision });
      const batch = await this.channel.next("sync.batch");
      for (const roster of batch.rosters) {
        this.roster = unwrap(await verifyRosterChange(this.roster, roster));
      }
      const newest = batch.envelopes.at(-1);
      if (newest) await this.takeKey(newest);
      events.push(...batch.events);
      this.seq = batch.events.at(-1)?.seq ?? this.seq;
      hasMore = batch.hasMore;
    }
    return events;
  }

  // Files

  async uploadFile(bytes: Bytes): Promise<{ blobId: string; file: FileReference }> {
    const blobId = crypto.randomUUID();
    const file = createFile(bytes.length);
    await this.startBlob(blobId, bytes.length);
    for (let index = 0; index < file.chunks; index++) {
      await this.uploadChunk(blobId, file, index, bytes);
    }
    return { blobId, file };
  }

  startBlob(blobId: string, size: number) {
    const path = `/v1/spaces/${this.spaceId}/blobs`;
    const body = JSON.stringify({ blobId, size });
    return requestJson(this.relay.transport, this.#signed("POST", path, body), blobResponse);
  }

  async uploadChunk(blobId: string, file: FileReference, index: number, bytes: Bytes) {
    const part = bytes.slice(index * CHUNK_BYTES, (index + 1) * CHUNK_BYTES);
    const chunk = unwrap(await sealChunk(file, blobId, index, part));
    await this.request("PUT", `/blobs/${blobId}/${index}`, chunk);
  }

  async sendFile(name: string, bytes: Bytes, targets: Targets = "all"): Promise<EncryptedItem> {
    const { blobId, file } = await this.uploadFile(bytes);
    const mime = "application/octet-stream";
    const item = await this.seal({ kind: "file", name, mime, file }, { targets, blobId });
    await this.put(item);
    return item;
  }

  async download(blobId: string, file: FileReference): Promise<Bytes> {
    const parts: Bytes[] = [];
    for (let index = 0; index < file.chunks; index++) {
      const chunk = await this.request("GET", `/blobs/${blobId}/${index}`);
      parts.push(unwrap(await openChunk(file, blobId, index, chunk)));
    }
    return concatBytes(...parts);
  }

  // Devices

  /** Signs a change of the roster, with a new space key if `rotate` is set. */
  async change(change: RosterChange, rotate = false) {
    const key = rotate ? nextSpaceKey(this.key) : this.key;
    const signer = { id: this.id, keys: this.keys };
    const roster = unwrap(await changeRoster(this.roster, change, key, signer));
    const envelopes =
      rotate || change.devices || change.recovery ? await this.#seal(roster, key) : [];
    return { roster, key, envelopes };
  }

  async #seal(roster: VerifiedRoster, key: SpaceKey): Promise<KeyEnvelope[]> {
    return unwrap(await sealForAll(roster.roster, key));
  }

  /** Changes the roster and waits until the relay has accepted it. */
  async changeRoster(change: RosterChange, rotate = false) {
    const next = await this.change(change, rotate);
    this.channel.send({
      type: "roster.put",
      roster: next.roster.signed,
      envelopes: next.envelopes,
    });
    await this.channel.next("roster.changed");
    this.roster = next.roster;
    this.key = next.key;
  }

  async removeDevice(deviceId: string) {
    const devices = this.roster.roster.devices.filter((device) => device.deviceId !== deviceId);
    await this.changeRoster({ devices, inbox: null }, true);
  }

  /** Takes the next change that another device made. */
  async receiveRoster() {
    const { roster, envelope } = await this.channel.next("roster.changed");
    this.roster = unwrap(await verifyRosterChange(this.roster, roster));
    if (envelope) await this.takeKey(envelope);
  }

  async takeKey(envelope: KeyEnvelope) {
    const { keyCheck } = this.roster.roster;
    this.key = unwrap(await openSpaceKey(this.spaceId, envelope, this.keys.agree, keyCheck));
  }

  // HTTP

  #signed(
    method: TransportRequest["method"],
    path: string,
    body?: string | Bytes,
  ): TransportRequest {
    const headers = { Authorization: `Bearer ${this.token}` };
    return body === undefined ? { method, path, headers } : { method, path, headers, body };
  }

  /** `path` continues the address of the space. */
  request(method: TransportRequest["method"], path: string, body?: string | Bytes): Promise<Bytes> {
    const full = `/v1/spaces/${this.spaceId}${path}`;
    return requestBytes(this.relay.transport, this.#signed(method, full, body));
  }

  requestJson<Body>(
    method: TransportRequest["method"],
    path: string,
    schema: Parameters<typeof parseBody<Body>>[0],
    body?: string,
  ): Promise<Body> {
    return requestJson(this.relay.transport, this.#signed(method, path, body), schema);
  }
}
