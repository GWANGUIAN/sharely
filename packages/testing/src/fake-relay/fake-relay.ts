import {
  CHUNK_BYTES,
  chunkCount,
  DEFAULT_LIMITS,
  type Limits,
  ok,
  RECOVERY_SIGNER,
} from "@sharely/core";
import { verifyOwnSignature } from "@sharely/crypto";
import { type InboxTarget, sealForInbox } from "@sharely/crypto/seal";
import type {
  ClockPort,
  SocketListener,
  TransportPort,
  TransportRequest,
  TransportResponse,
} from "@sharely/platform";
import {
  type Bytes,
  createBlobRequest,
  createId,
  createSpaceRequest,
  findPairingRequest,
  findRecoveryRequest,
  parseBody,
  protocolError,
  pushAddressSchema,
  putRecoveryRequest,
  recoverRequest,
  toUtf8,
} from "@sharely/protocol";
import { FakeConnection } from "./connection.ts";
import { FakePairing } from "./fake-pairing.ts";
import { FakeSpace, fail, type Outcome } from "./fake-space.ts";

export interface FakeRelayOptions {
  clock: ClockPort;
  limits?: Limits;
}

/** Accepted any number of times. */
export const FAKE_REGISTRATION_KEY = "SHRL-2222-2222-2222-2222";
const SEAL_BYTES = 28;
const nothing = () => undefined;

const answer = (status: number, body: Bytes): TransportResponse => ({ status, body });
const reply = (outcome: Outcome<unknown>, status = 200): TransportResponse => {
  if (!outcome.ok) return answer(400, toUtf8(JSON.stringify(outcome.error)));
  if (outcome.value === undefined) return answer(204, new Uint8Array());
  return answer(status, toUtf8(JSON.stringify(outcome.value)));
};

/**
 * A relay in memory, without delays, for tests that have to control time and faults. It speaks the
 * real protocol and checks signatures. `relayContract` runs against it and against the real one.
 */
export class FakeRelay implements TransportPort {
  readonly audience = "relay.fake";
  readonly spaces = new Map<string, FakeSpace>();
  readonly pairings = new Map<string, FakePairing>();
  readonly #clock: ClockPort;
  readonly #limits: Limits;

  constructor({ clock, limits = DEFAULT_LIMITS }: FakeRelayOptions) {
    this.#clock = clock;
    this.#limits = limits;
  }

  space(spaceId: string): FakeSpace {
    const space = this.spaces.get(spaceId);
    if (!space) throw new Error("there is no such space");
    return space;
  }

  async connect(path: string, listener: SocketListener) {
    const [, , kind, id = ""] = path.split("/");
    const target = kind === "spaces" ? this.spaces.get(id) : this.pairings.get(id);
    const connection = new FakeConnection(listener);
    if (!target && kind === "spaces") {
      connection.close(4003, protocolError("SPACE_NOT_FOUND"));
      return ok(connection.socket(nothing, nothing));
    }
    if (!target) return { ok: false, error: "unreachable" } as const;
    const { receive, onClose } = target.open(connection);
    return ok(connection.socket(receive, onClose));
  }

  async request(request: TransportRequest) {
    return ok(await this.#route(request));
  }

  async #route({ method, path, headers = {}, body }: TransportRequest): Promise<TransportResponse> {
    const [, , kind, id = "", part, blobId = "", index] = path.split("/");
    const text = typeof body === "string" ? body : "";
    if (path === "/v1/spaces" && method === "POST") return reply(await this.#create(text), 201);
    if (path === "/v1/pairings/find") return reply(this.#findPairing(text));
    if (path === "/v1/recovery/find") return reply(this.#findRecovery(text));
    if (path === "/v1/recovery") return reply(await this.#recover(text));

    const token = headers.Authorization?.replace("Bearer ", "") ?? "";
    const [tokenSpace = "", deviceId = "", expiresAt] = token.split("/");
    const space = this.spaces.get(tokenSpace);
    if (!space || Number(expiresAt) <= this.#clock.now()) return reply(fail("UNAUTHORIZED"));
    if (!space.isActive(deviceId)) return reply(fail("DEVICE_REVOKED"));
    if (path === "/v1/pairings") return reply(this.#startPairing(space), 201);
    if (path === `/v1/spaces/${tokenSpace}/recovery` && method === "PUT") {
      const recovery = parseBody(putRecoveryRequest, text);
      return reply(recovery.ok ? space.putRecovery(recovery.value) : recovery);
    }
    if (path === `/v1/spaces/${tokenSpace}/push` && method === "PUT") {
      const address = parseBody(pushAddressSchema, text);
      if (address.ok) space.pushAddresses.push(address.value);
      return reply(address.ok ? ok(undefined) : address);
    }
    if (id === tokenSpace && part === "inbox-tokens") {
      return reply(space.inboxTokens(method, deviceId, blobId), method === "POST" ? 201 : 200);
    }
    if (kind !== "spaces" || id !== tokenSpace || part !== "blobs") {
      return reply(fail("UNAUTHORIZED"));
    }
    if (index === undefined) return reply(this.#blob(space, deviceId, method, blobId, text));
    if (method === "PUT" && body instanceof Uint8Array) {
      return reply(this.#storeChunk(space, deviceId, blobId, Number(index), body));
    }
    const blob = space.blobs.get(blobId);
    const chunk = blob?.itemId ? blob.chunks.get(Number(index)) : undefined;
    return chunk ? answer(200, chunk) : reply(fail("BLOB_NOT_FOUND"));
  }

  async #create(text: string): Promise<Outcome<unknown>> {
    const body = parseBody(createSpaceRequest, text);
    if (!body.ok) return body;
    const { registrationKey, roster, envelopes } = body.value;
    if (registrationKey !== FAKE_REGISTRATION_KEY) return fail("REGISTRATION_KEY_INVALID");
    const first = await verifyOwnSignature(roster);
    if (!first.ok || first.value.roster.revision !== 1) return fail("ROSTER_INVALID");
    const { spaceId } = first.value.roster;
    const known = this.spaces.get(spaceId);
    if (known && known.rosters[0]?.signed.body !== roster.body) return fail("ROSTER_INVALID");
    if (!known) {
      const onEmpty = () => this.spaces.delete(spaceId);
      const { now } = this.#clock;
      const options = { audience: this.audience, limits: this.#limits, now, onEmpty };
      this.spaces.set(spaceId, new FakeSpace(first.value, envelopes, options));
    }
    return ok({ spaceId });
  }

  #startPairing(space: FakeSpace): Outcome<unknown> {
    if (space.current.devices.length >= this.#limits.devices) return fail("DEVICE_LIMIT");
    const code = String(100_000 + this.pairings.size);
    const pairing = new FakePairing(this.#clock, code);
    this.pairings.set(pairing.response.pairingId, pairing);
    return ok(pairing.response);
  }

  #findPairing(text: string): Outcome<unknown> {
    const body = parseBody(findPairingRequest, text);
    if (!body.ok) return body;
    const found = [...this.pairings.values()].find(
      ({ stage, response }) => stage === "open" && response.code === body.value.code,
    );
    return found ? ok({ pairingId: found.response.pairingId }) : fail("PAIRING_NOT_FOUND");
  }

  #recoverable(lookup: string) {
    for (const space of this.spaces.values()) {
      if (space.recovery?.lookup === lookup) return { space, recovery: space.recovery };
    }
    return null;
  }

  #findRecovery(text: string): Outcome<unknown> {
    const body = parseBody(findRecoveryRequest, text);
    if (!body.ok) return body;
    const found = this.#recoverable(body.value.lookup);
    return found ? ok(found.space.readRecovery(found.recovery)) : fail("SPACE_NOT_FOUND");
  }

  async #recover(text: string): Promise<Outcome<unknown>> {
    const body = parseBody(recoverRequest, text);
    if (!body.ok) return body;
    const { lookup, roster, envelopes } = body.value;
    const found = this.#recoverable(lookup);
    if (!found) return fail("SPACE_NOT_FOUND");
    return found.space.changeRoster(RECOVERY_SIGNER, roster, envelopes);
  }

  #blob(
    space: FakeSpace,
    deviceId: string,
    method: string,
    blobId: string,
    text: string,
  ): Outcome<unknown> {
    const describe = ({ size, chunks }: { size: number; chunks: Map<number, Bytes> }) => ({
      size,
      chunks: chunkCount(size),
      received: [...chunks.keys()].sort((a, b) => a - b),
    });
    if (method === "POST") {
      const body = parseBody(createBlobRequest, text);
      if (!body.ok) return body;
      const started = space.startBlob(deviceId, body.value.blobId, body.value.size);
      return started.ok ? ok(describe(started.value)) : started;
    }
    const blob = space.uploading(deviceId, blobId);
    if (method === "DELETE") {
      if (blob) space.blobs.delete(blobId);
      return ok(undefined);
    }
    return blob ? ok(describe(blob)) : fail("BLOB_NOT_FOUND");
  }

  #storeChunk(
    space: FakeSpace,
    deviceId: string,
    blobId: string,
    index: number,
    chunk: Bytes,
  ): Outcome<undefined> {
    const blob = space.uploading(deviceId, blobId);
    if (!blob || index >= chunkCount(blob.size)) return fail("BLOB_NOT_FOUND");
    const expected = Math.min(CHUNK_BYTES, blob.size - index * CHUNK_BYTES) + SEAL_BYTES;
    if (chunk.length !== expected) return fail("INVALID_MESSAGE");
    blob.chunks.set(index, chunk.slice());
    return ok(undefined);
  }

  /** Content from the iPhone shortcut. */
  async receiveShortcut(spaceId: string, mime: string, bytes: Bytes): Promise<string> {
    const space = this.space(spaceId);
    const { inbox } = space.current;
    if (!inbox) throw new Error("the shortcut is off");
    const createdAt = this.#clock.now();
    const target: InboxTarget = {
      spaceId,
      inboxKey: inbox.publicKey,
      itemId: createId(createdAt),
      blobId: createId(createdAt),
      createdAt,
    };
    const sealed = await sealForInbox(target, { mime, name: "shortcut", bytes });
    if (!sealed.ok) throw new Error(sealed.error);
    const { item, chunk } = sealed.value;
    if (chunk && item.blobId) {
      const blob = space.startBlob(null, item.blobId, bytes.length);
      if (blob.ok) blob.value.chunks.set(0, chunk);
    }
    space.items.store(item, null);
    return item.itemId;
  }
}
