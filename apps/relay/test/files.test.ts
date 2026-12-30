import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { CHUNK_BYTES, DEFAULT_LIMITS } from "@sharely/core";
import { createFile } from "@sharely/crypto";
import { blobResponse } from "@sharely/protocol";
import { addDevice, type VirtualDevice } from "@sharely/testing";
import { describe, expect, it } from "vitest";
import { createSpace, randomFile, spaceOf } from "./kit.ts";

const chunksOf = async ({ spaceId }: VirtualDevice) =>
  (await env.BLOBS.list({ prefix: `${spaceId}/` })).objects.length;

const storedBytes = ({ spaceId }: VirtualDevice) =>
  env.DB.prepare("SELECT stored_bytes FROM spaces WHERE id = ?")
    .bind(spaceId)
    .first<number>("stored_bytes");

const statusOf = (device: VirtualDevice, blobId: string) =>
  device.requestJson("GET", `/v1/spaces/${device.spaceId}/blobs/${blobId}`, blobResponse);

describe("files", () => {
  it("delivers a file of several chunks and then forgets it", async () => {
    const first = await createSpace();
    const second = await addDevice(first);
    const bytes = randomFile(CHUNK_BYTES + 1234);
    await first.sendFile("photo.bin", bytes);
    expect(await chunksOf(first)).toBe(2);
    expect(await storedBytes(first)).toBeGreaterThan(bytes.length - 1);

    const { item } = await second.channel.next("item.new");
    const content = await second.open(item);
    if (content.kind !== "file" || !item.blobId) throw new Error("not a file");
    expect(await second.download(item.blobId, content.file)).toEqual(bytes);

    second.channel.send({ type: "item.ack", itemIds: [item.itemId] });
    await first.channel.next("item.delivered");
    await runDurableObjectAlarm(spaceOf(first));
    expect(await chunksOf(first)).toBe(0);
    expect(await storedBytes(first)).toBe(0);
    await expect(second.download(item.blobId, content.file)).rejects.toThrow("BLOB_NOT_FOUND");
  });

  it("continues an upload where it stopped", async () => {
    const device = await createSpace();
    const bytes = randomFile(2 * CHUNK_BYTES + 5);
    const blobId = crypto.randomUUID();
    const file = createFile(bytes.length);
    await device.startBlob(blobId, bytes.length);
    await device.uploadChunk(blobId, file, 0, bytes);
    await device.uploadChunk(blobId, file, 2, bytes);
    await device.connect();
    // Asking again is safe, in case the first answer got lost.
    await device.startBlob(blobId, bytes.length);
    expect(await statusOf(device, blobId)).toEqual({
      size: bytes.length,
      chunks: 3,
      received: [0, 2],
    });
    const item = await device.seal({ kind: "file", name: "a", mime: "b", file }, { blobId });
    await expect(device.put(item)).rejects.toThrow("BLOB_NOT_FOUND");
    await device.uploadChunk(blobId, file, 1, bytes);
    await device.put(item);
  });

  it("refuses chunks of the wrong size, index or device", async () => {
    const first = await createSpace();
    const second = await addDevice(first);
    const blobId = crypto.randomUUID();
    await first.startBlob(blobId, 100);
    const put = (device: VirtualDevice, index: number, size: number) =>
      device.request("PUT", `/blobs/${blobId}/${index}`, new Uint8Array(size));
    await expect(put(first, 0, 100)).rejects.toThrow("INVALID_MESSAGE");
    await expect(put(first, 1, 128)).rejects.toThrow("BLOB_NOT_FOUND");
    await expect(put(second, 0, 128)).rejects.toThrow("BLOB_NOT_FOUND");
    expect(await chunksOf(first)).toBe(0);
    await put(first, 0, 128);
    await expect(second.request("GET", `/blobs/${blobId}/0`)).rejects.toThrow("BLOB_NOT_FOUND");
  });

  it("refuses files over the limits of a file and of the whole relay", async () => {
    const device = await createSpace();
    const start = (size: number) => device.startBlob(crypto.randomUUID(), size);
    await expect(start(DEFAULT_LIMITS.fileBytes + 1)).rejects.toThrow("FILE_TOO_LARGE");
    // The relay of the tests holds 100 MiB.
    await start(90 * 1024 * 1024);
    await expect(start(20 * 1024 * 1024)).rejects.toThrow("QUOTA_EXCEEDED");
    const other = await createSpace();
    await expect(other.startBlob(crypto.randomUUID(), 20 * 1024 * 1024)).rejects.toThrow(
      "QUOTA_EXCEEDED",
    );
  });

  it("frees the space of a cancelled and of an expired upload", async () => {
    const device = await createSpace();
    const { blobId } = await device.uploadFile(randomFile(10));
    await device.request("DELETE", `/blobs/${blobId}`);
    await runDurableObjectAlarm(spaceOf(device));
    expect(await chunksOf(device)).toBe(0);

    await device.uploadFile(randomFile(10));
    await runInDurableObject(spaceOf(device), async (_, state) => {
      state.storage.sql.exec("UPDATE blobs SET purge_at = 1");
    });
    await runDurableObjectAlarm(spaceOf(device));
    expect(await chunksOf(device)).toBe(0);
    expect(await storedBytes(device)).toBe(0);
  });
});
