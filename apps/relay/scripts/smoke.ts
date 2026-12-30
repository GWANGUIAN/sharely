// pnpm --filter @sharely/relay smoke <preview|production> <address>
// Two virtual devices go through everything on a real relay, and delete their space at the end.
import { randomBytes } from "node:crypto";
import {
  createKey,
  type Environment,
  openAccount,
  openDatabase,
  type Query,
  readPepper,
  revokeKey,
} from "@sharely/admin";
import { CHUNK_BYTES } from "@sharely/core";
import { invite, join, type RelayAddress, VirtualDevice } from "@sharely/testing";
import { createNodeTransport } from "./node-transport.ts";
import { main, readEnvironment } from "./wrangler.ts";

const LIMIT_MS = 90_000;
/** Cloudflare puts an object to sleep after about 10 quiet seconds. Nothing tells when it does. */
const QUIET_MS = 15_000;
const AUDIENCE: Record<Environment, string> = {
  preview: "sharely-relay-preview",
  production: "relay.sharely.stream",
};
/** Easy to find, should the relay ever write what it must not. */
const MARKER = `sharely-smoke-${randomBytes(6).toString("hex")}`;

function check(name: string, passed: boolean) {
  if (!passed) throw new Error(`failed: ${name}`);
  console.log(`ok  ${name}`);
}

const isRefused = (attempt: Promise<unknown>, code: string) =>
  attempt.then(
    () => false,
    (error) => String(error).includes(code),
  );

async function pair(host: VirtualDevice, relay: RelayAddress, way: "code" | "link") {
  const invitation = await invite(host);
  const from = way === "link" ? { link: invitation.link } : { code: invitation.code };
  const [guest] = await Promise.all([join(relay, from, way), invitation.admit()]);
  await guest.connect();
  return guest;
}

async function deliver(first: VirtualDevice, second: VirtualDevice) {
  await first.sendText(MARKER);
  const { content } = await second.receive();
  check("text arrives", "text" in content && content.text === MARKER);
  await first.channel.next("item.delivered");

  const bytes = new Uint8Array(CHUNK_BYTES + 100_000).fill(7);
  bytes.set(new TextEncoder().encode(MARKER));
  await first.sendFile(`${MARKER}.bin`, bytes);
  const { item } = await second.channel.next("item.new");
  const file = await second.open(item);
  if (file.kind !== "file" || !item.blobId) throw new Error("failed: the file did not arrive");
  const received = await second.download(item.blobId, file.file);
  check("a file of two chunks arrives", Buffer.from(received).equals(bytes));
  second.channel.send({ type: "item.ack", itemIds: [item.itemId] });
  await first.channel.next("item.delivered");

  second.disconnect();
  await first.sendText(`${MARKER} later`);
  await second.connect();
  check("a device that was offline catches up", (await second.sync()).length === 1);
}

async function run(relay: RelayAddress, query: Query, pepper: string) {
  const wanted = { memo: "smoke test", uses: 1, days: 1 };
  const { id, key } = await createKey(query, pepper, wanted);
  let owner: VirtualDevice | null = null;
  try {
    const unknown = VirtualDevice.createSpace(relay, "SHRL-2222-2222-2222-2222");
    const refusal = await isRefused(unknown, "REGISTRATION_KEY_INVALID");
    check("an unknown registration key is refused", refusal);
    const first = await VirtualDevice.createSpace(relay, key);
    owner = first;
    await first.connect();
    console.log(`space ${first.spaceId}, marker ${MARKER}`);
    const again = VirtualDevice.createSpace(relay, key);
    check("a used key is refused", await isRefused(again, "REGISTRATION_KEY_USED"));

    const second = await pair(first, relay, "link");
    check("a device joins by QR code", true);
    await deliver(first, second);

    const { seq } = second;
    await new Promise((resolve) => setTimeout(resolve, QUIET_MS));
    await first.sendText(MARKER);
    await second.receive();
    check("connections and numbers survive a quiet while", second.seq === seq + 1);

    const third = await pair(first, relay, "code");
    check("a device joins by six digits", true);
    const { channel } = third;
    await first.removeDevice(third.id);
    check("a removed device is disconnected", (await channel.closed) === 4003);
    check("it cannot come back", await isRefused(third.connect(), "DEVICE_REVOKED"));

    second.channel.send({ type: "device.leave" });
    await second.channel.closed;
  } finally {
    await revokeKey(query, id);
    if (owner) await deleteSpace(owner);
  }
  await untilDeleted(query, id);
  check("the test space is gone", true);
}

/** Works after a failure halfway too, so it connects anew. The last device takes the space with it. */
async function deleteSpace(owner: VirtualDevice) {
  await owner.connect();
  if (owner.roster.roster.devices.length > 1) {
    const devices = owner.roster.roster.devices.filter(({ deviceId }) => deviceId === owner.id);
    await owner.changeRoster({ devices, inbox: null }, true);
  }
  owner.channel.send({ type: "device.leave" });
  await owner.channel.closed;
}

/** The relay deletes a space in the background. The limit of the whole run ends the waiting. */
async function untilDeleted(query: Query, keyId: string): Promise<void> {
  for (;;) {
    const waiting = await query(
      "SELECT id FROM spaces WHERE registration_key_id = ? AND deleted_at IS NULL",
      keyId,
    );
    if (waiting.length === 0) return;
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
}

await main(async () => {
  const environment = readEnvironment();
  const address = process.argv[3]?.replace(/\/$/, "");
  if (!address?.startsWith("http")) throw new Error("say where: the address of the relay");
  const pepper = readPepper(environment);
  if (!pepper) throw new Error(`run first: pnpm --filter @sharely/relay secrets ${environment}`);
  const relay = { transport: createNodeTransport(address), audience: AUDIENCE[environment] };
  const query = await openDatabase(await openAccount(), environment);
  const late = new Promise<never>((_, reject) => {
    setTimeout(() => reject(new Error("the relay took too long")), LIMIT_MS).unref();
  });
  await Promise.race([run(relay, query, pepper), late]);
  console.log("\nEverything works.");
});
