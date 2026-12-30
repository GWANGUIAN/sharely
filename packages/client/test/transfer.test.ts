import { CHUNK_BYTES, DEFAULT_LIMITS } from "@sharely/core";
import { createFakeFile, type FileSource } from "@sharely/platform";
import { unwrap } from "@sharely/testing";
import { describe, expect, it } from "vitest";
import { createWorld, firstDifference, patterned, type TestDevice, type World } from "./world.ts";

const HOUR = 60 * 60 * 1000;
const FIVE_CHUNKS = 4 * CHUNK_BYTES + 1234;

async function twoDevices(world = createWorld()) {
  const pc = await world.device("pc");
  const phone = await world.device("phone", pc);
  unwrap(await phone.client.updateSettings({ autoDownloadBytes: Number.MAX_SAFE_INTEGER }));
  return { world, pc, phone };
}

const pick = (device: TestDevice, bytes: Uint8Array<ArrayBuffer>, ref: string | null = "a.bin") => {
  const file = createFakeFile("a.bin", "application/octet-stream", bytes, ref);
  device.files.add(file);
  return file;
};
const send = async (device: TestDevice, file: FileSource) =>
  unwrap(await device.client.sendFile(file));

const uploadsOf = ({ network }: TestDevice) =>
  network.tried.requests.filter((line) => line.startsWith("PUT")).length;
const progressOf = (device: TestDevice, itemId: string) => {
  const state = device.items.find((item) => item.itemId === itemId)?.state;
  return state && "transferred" in state ? state.transferred : null;
};
const arrived = (world: World, device: TestDevice, itemId: string) =>
  world.until(() => device.stepOf(itemId) === "received");

describe("files", () => {
  it.each([
    ["empty", 0],
    ["exactly one chunk", CHUNK_BYTES],
    ["several chunks", FIVE_CHUNKS],
  ])("arrive unchanged: %s", async (_, size) => {
    const { world, pc, phone } = await twoDevices();
    const bytes = patterned(size);
    const itemId = await send(pc, pick(pc, bytes));
    await arrived(world, phone, itemId);
    expect(firstDifference(phone.files.saved.get("a.bin"), bytes)).toBeNull();
    // The relay forgets it once everyone has it.
    await world.until(() => world.relay.space(pc.spaceId).blobs.size === 0);
  });

  it("does not hold up the text that is sent meanwhile", async () => {
    const { world, pc, phone } = await twoDevices();
    const itemId = await send(pc, pick(pc, patterned(FIVE_CHUNKS)));
    await pc.send("quick");
    await world.until(() => phone.received.includes("quick"));
    expect(pc.stepOf(itemId)).toBe("uploading");
  });

  it("continues after being cut again and again, in both directions", async () => {
    const { world, pc, phone } = await twoDevices();
    const bytes = patterned(9 * CHUNK_BYTES + 7);
    const itemId = await send(pc, pick(pc, bytes));
    for (const part of [1, 2, 4, 6, 8]) {
      await world.until(
        () =>
          pc.stepOf(itemId) !== "uploading" || (progressOf(pc, itemId) ?? 0) >= part * CHUNK_BYTES,
      );
      pc.network.cut();
    }
    await world.until(() => phone.stepOf(itemId) === "downloading");
    for (const part of [1, 2, 4, 6, 8]) {
      await world.until(
        () =>
          phone.stepOf(itemId) !== "downloading" ||
          (progressOf(phone, itemId) ?? 0) >= part * CHUNK_BYTES,
      );
      phone.network.cut();
    }
    await arrived(world, phone, itemId);
    expect(firstDifference(phone.files.saved.get("a.bin"), bytes)).toBeNull();
    // At most the three that were on the way are sent again each time.
    expect(uploadsOf(pc)).toBeLessThanOrEqual(10 + 5 * 3);
  });

  it("continues both sides after a restart", async () => {
    const { world, pc, phone } = await twoDevices();
    const bytes = patterned(6 * CHUNK_BYTES);
    const itemId = await send(pc, pick(pc, bytes));
    await world.until(() => (progressOf(pc, itemId) ?? 0) >= 2 * CHUNK_BYTES);
    await pc.restart();
    await world.until(() => pc.stepOf(itemId) === "sent");
    expect(uploadsOf(pc)).toBeLessThanOrEqual(4);
    await world.until(() => (progressOf(phone, itemId) ?? 0) >= 2 * CHUNK_BYTES);
    await phone.restart();
    await arrived(world, phone, itemId);
    const downloads = phone.network.tried.requests.filter((line) => /^GET .*\/\d+$/.test(line));
    expect(downloads.length).toBeLessThanOrEqual(4);
    expect(firstDifference(phone.files.saved.get("a.bin"), bytes)).toBeNull();
  });

  it("does not wait for requests that died while the computer slept", async () => {
    const { world, pc, phone } = await twoDevices();
    const itemId = await send(pc, pick(pc, patterned(FIVE_CHUNKS)));
    await world.until(() => (progressOf(pc, itemId) ?? 0) >= CHUNK_BYTES);
    pc.network.freeze();
    const before = world.clock.now();
    pc.lifecycle.emit("resumed");
    await arrived(world, phone, itemId);
    expect(world.clock.now() - before).toBeLessThan(15_000);
  });

  it("pauses, stays paused after a restart, and goes on", async () => {
    const { world, pc, phone } = await twoDevices();
    const bytes = patterned(FIVE_CHUNKS);
    const itemId = await send(pc, pick(pc, bytes));
    await world.until(() => (progressOf(pc, itemId) ?? 0) >= CHUNK_BYTES);
    unwrap(await pc.client.pause(itemId));
    const tried = uploadsOf(pc);
    await world.clock.advance(60_000);
    expect(uploadsOf(pc)).toBe(tried);
    await pc.restart();
    await pc.ready();
    await world.clock.advance(60_000);
    expect(pc.item(itemId).state).toMatchObject({ step: "uploading", phase: "paused" });
    unwrap(await pc.client.resume(itemId));
    await arrived(world, phone, itemId);
    expect(firstDifference(phone.files.saved.get("a.bin"), bytes)).toBeNull();
  });

  it("cancels an upload and a download, and leaves nothing behind", async () => {
    const { world, pc, phone } = await twoDevices();
    const first = await send(pc, pick(pc, patterned(FIVE_CHUNKS)));
    await world.until(() => (progressOf(pc, first) ?? 0) >= CHUNK_BYTES);
    unwrap(await pc.client.remove(first));
    await world.clock.advance(5_000);
    expect(world.relay.space(pc.spaceId).blobs.size).toBe(0);
    expect(phone.items).toEqual([]);

    const second = await send(pc, pick(pc, patterned(FIVE_CHUNKS)));
    await world.until(() => (progressOf(phone, second) ?? 0) >= CHUNK_BYTES);
    unwrap(await pc.client.remove(second));
    await world.until(() => phone.items.length === 0);
    await world.clock.advance(5_000);
    expect(phone.files.partial.size).toBe(0);
    expect(phone.files.saved.size).toBe(0);
  });

  it("waits for the person before it downloads a large file", async () => {
    const { world, pc, phone } = await twoDevices();
    unwrap(await phone.client.updateSettings({ autoDownloadBytes: 1_000 }));
    const itemId = await send(pc, pick(pc, patterned(2_000)));
    await world.until(() => phone.stepOf(itemId) === "offered");
    await phone.restart();
    await world.clock.advance(5_000);
    expect(phone.stepOf(itemId)).toBe("offered");
    expect(world.relay.space(pc.spaceId).blobs.size).toBe(1);
    unwrap(await phone.client.download(itemId));
    await arrived(world, phone, itemId);
  });

  it.each(["before the restart", "while it was sent"])(
    "stops when the file changed %s",
    async (when) => {
      const { world, pc, phone } = await twoDevices();
      const file = pick(pc, patterned(FIVE_CHUNKS));
      const itemId = await send(pc, file);
      await world.until(() => (progressOf(pc, itemId) ?? 0) >= CHUNK_BYTES);
      file.change(patterned(FIVE_CHUNKS, 9));
      if (when === "before the restart") await pc.restart();
      await world.until(() => pc.stepOf(itemId) === "failed");
      expect(pc.item(itemId).state).toMatchObject({ reason: "file-changed" });
      expect(phone.items).toEqual([]);
      // Trying again sends the file as it is now, and none of the old chunks.
      unwrap(await pc.client.retry(itemId));
      await arrived(world, phone, itemId);
      expect(firstDifference(phone.files.saved.get("a.bin"), patterned(FIVE_CHUNKS, 9))).toBeNull();
    },
  );

  it("asks for the file again when it cannot be opened after a restart", async () => {
    const { world, pc, phone } = await twoDevices();
    pc.network.offline();
    const bytes = patterned(100);
    const itemId = await send(pc, pick(pc, bytes, null));
    await pc.restart();
    await world.until(() => pc.stepOf(itemId) === "failed");
    expect(pc.item(itemId).state).toMatchObject({ reason: "file-missing", canRetry: false });
    unwrap(await pc.client.retry(itemId, pick(pc, bytes, null)));
    await arrived(world, phone, itemId);
  });

  it("starts anew when the relay has thrown the half upload away", async () => {
    const { world, pc, phone } = await twoDevices();
    const itemId = await send(pc, pick(pc, patterned(FIVE_CHUNKS)));
    await world.until(() => (progressOf(pc, itemId) ?? 0) >= CHUNK_BYTES);
    world.relay.space(pc.spaceId).blobs.clear();
    await arrived(world, phone, itemId);
    expect(firstDifference(phone.files.saved.get("a.bin"), patterned(FIVE_CHUNKS))).toBeNull();
  });

  it("says why a file cannot come any more", async () => {
    const { world, pc, phone } = await twoDevices();
    unwrap(await phone.client.updateSettings({ autoDownloadBytes: 0 }));
    const itemId = await send(pc, pick(pc, patterned(2_000)));
    await world.until(() => phone.stepOf(itemId) === "offered");
    await world.clock.advance(25 * HOUR);
    expect(phone.item(itemId).state).toMatchObject({ step: "failed", reason: "expired" });
  }, 30_000);

  it("refuses a file over the limit before it reads anything", async () => {
    const { pc } = await twoDevices();
    const size = DEFAULT_LIMITS.fileBytes + 1;
    const file = { ...pick(pc, patterned(1)), size };
    expect(await pc.client.sendFile(file)).toEqual({ ok: false, error: "too-large" });
  });

  it("tells when the space is full", async () => {
    const world = createWorld(1, { ...DEFAULT_LIMITS, spaceBytes: 1_000 });
    const pc = await world.device("pc");
    const itemId = await send(pc, pick(pc, patterned(2_000)));
    await world.until(() => pc.stepOf(itemId) === "failed");
    expect(pc.item(itemId).state).toMatchObject({ reason: "relay-full" });
  });

  it("starts a download over when its half file was deleted", async () => {
    const { world, pc, phone } = await twoDevices();
    const bytes = patterned(FIVE_CHUNKS);
    const itemId = await send(pc, pick(pc, bytes));
    await world.until(() => (progressOf(phone, itemId) ?? 0) >= 2 * CHUNK_BYTES);
    phone.crash();
    for (const ref of phone.files.partial.keys()) phone.files.lose(ref);
    await phone.open();
    await arrived(world, phone, itemId);
    expect(firstDifference(phone.files.saved.get("a.bin"), bytes)).toBeNull();
  });

  it("holds at most three chunks at a time, for all files together", async () => {
    const { world, pc, phone } = await twoDevices();
    let held = 0;
    let most = 0;
    const requests = pc.network.request;
    pc.network.request = async (request) => {
      if (request.method !== "PUT") return requests(request);
      held += 1;
      most = Math.max(most, held);
      const answer = await requests(request);
      held -= 1;
      return answer;
    };
    const ids: string[] = [];
    for (const seed of [1, 2]) ids.push(await send(pc, pick(pc, patterned(FIVE_CHUNKS, seed))));
    for (const itemId of ids) await arrived(world, phone, itemId);
    expect(most).toBe(3);
  });
});

describe("long text", () => {
  it("travels as a file and arrives as text, also over a restart", async () => {
    const { world, pc, phone } = await twoDevices();
    unwrap(await phone.client.updateSettings({ autoDownloadBytes: 0 }));
    const text = "가나다라 🐳 ".repeat(20_000);
    pc.network.offline();
    const itemId = await pc.send(text);
    await pc.restart();
    await arrived(world, phone, itemId);
    expect(unwrap(await phone.client.readText(itemId))).toBe(text);
    expect(unwrap(await pc.client.readText(itemId))).toBe(text);
    const { body } = phone.item(itemId);
    if (body.kind !== "text") throw new Error("not text");
    expect(body.isPreview).toBe(true);
    expect(text.startsWith(body.text)).toBe(true);
    expect(phone.files.saved.size).toBe(0);
  });
});
