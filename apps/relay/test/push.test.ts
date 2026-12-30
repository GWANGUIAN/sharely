import { evictDurableObject, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { createInbox } from "@sharely/crypto";
import {
  fromBase64Url,
  fromUtf8,
  inboxResponse,
  inboxTokenResponse,
  type PushAddress,
} from "@sharely/protocol";
import { addDevice, requestJson, type VirtualDevice } from "@sharely/testing";
import { describe, expect, it, vi } from "vitest";
import { retryDelay } from "../src/space/push.ts";
import {
  appleError,
  createBrowser,
  fakePushServices,
  fcmError,
  itemOf,
  phoneAddress,
  readJwt,
} from "./fake-push.ts";
import { createRelay, createSpace, spaceOf } from "./kit.ts";

const register = (device: VirtualDevice, address: PushAddress) =>
  device.request("PUT", "/push", JSON.stringify(address));

const query = (device: VirtualDevice, sql: string) =>
  runInDurableObject(spaceOf(device), (_, state) => state.storage.sql.exec(sql).toArray());

const addresses = (device: VirtualDevice) => query(device, "SELECT device_id FROM push_addresses");
const queue = (device: VirtualDevice) => query(device, "SELECT * FROM push_queue");

/** As if the waiting time was over. */
async function runQueue(device: VirtualDevice) {
  await query(device, "UPDATE push_queue SET due_at = 0");
  await runDurableObjectAlarm(spaceOf(device));
}

/** The relay hears of the closed connection a moment later. */
async function goOffline(device: VirtualDevice) {
  device.disconnect();
  const isOnline = () =>
    runInDurableObject(spaceOf(device), (_, state) =>
      state
        .getWebSockets()
        .some((socket) => socket.deserializeAttachment()?.deviceId === device.id),
    );
  await vi.waitFor(async () => expect(await isOnline()).toBe(false));
}

async function pcAndPhone(address: PushAddress = phoneAddress()) {
  const services = fakePushServices();
  const pc = await createSpace();
  const phone = await addDevice(pc);
  await register(phone, address);
  await goOffline(phone);
  return { ...services, pc, phone };
}

const answerWith = (status: number) => () => new Response("", { status });
const noAnswer = () => {
  throw new TypeError("network");
};
const untilSent = (pushes: unknown[], count: number) =>
  vi.waitFor(() => expect(pushes).toHaveLength(count));
const untilIdle = (device: VirtualDevice) =>
  vi.waitFor(async () => expect(await queue(device)).toEqual([]));

describe("a push to Android", () => {
  it("says nothing but the ID of the item", async () => {
    const { pc, pushes, tokenRequests } = await pcAndPhone();
    const { itemId } = await pc.sendText("a private sentence");
    await untilSent(pushes, 1);
    const [push] = pushes;
    expect(push?.url).toBe("https://fcm.googleapis.com/v1/projects/sharely-test/messages:send");
    expect(push?.headers.get("Authorization")).toBe("Bearer google-access-1");
    expect(JSON.parse(fromUtf8(push?.body ?? new Uint8Array()) ?? "")).toEqual({
      message: {
        fid: "c".repeat(22),
        data: { v: "1", itemId },
        android: {
          priority: "HIGH",
          ttl: expect.stringMatching(/^6047\d\ds$|^604800s$/),
          collapse_key: "items",
        },
      },
    });
    const form = new URLSearchParams(tokenRequests[0]);
    const { header, claims, signature, signed } = readJwt(form.get("assertion") ?? "");
    expect(header).toEqual({ typ: "JWT", alg: "RS256" });
    expect(claims).toMatchObject({
      iss: "relay@sharely-test.example",
      scope: "https://www.googleapis.com/auth/firebase.messaging",
    });
    expect(claims.exp - claims.iat).toBe(3600);
    expect(signature).toHaveLength(256);
    expect(signed.length).toBeGreaterThan(100);
  });

  it("uses one access token for all pushes, also after the object slept", async () => {
    const { pc, pushes, tokenRequests } = await pcAndPhone();
    await pc.sendText("one");
    await untilSent(pushes, 1);
    await untilIdle(pc);
    await evictDurableObject(spaceOf(pc), { webSockets: "hibernate" });
    await pc.sendText("two");
    await runQueue(pc);
    await untilSent(pushes, 2);
    expect(tokenRequests).toHaveLength(1);
  });

  it("gets a new access token when Google refuses the old one", async () => {
    const { pc, pushes, tokenRequests, answers } = await pcAndPhone();
    await pc.sendText("one");
    await untilSent(pushes, 1);
    await untilIdle(pc);
    answers.push(answerWith(401));
    await pc.sendText("two");
    await runQueue(pc);
    await untilSent(pushes, 3);
    expect(tokenRequests).toHaveLength(2);
    expect(pushes[2]?.headers.get("Authorization")).toBe("Bearer google-access-2");
  });
});

describe("a push to a browser", () => {
  it("is encrypted, signed, and says nothing but the ID of the item", async () => {
    const browser = await createBrowser();
    const { pc, pushes, tokenRequests } = await pcAndPhone(browser.address);
    const { itemId } = await pc.sendText("a private sentence");
    await untilSent(pushes, 1);
    const push = pushes[0];
    if (!push) throw new Error("nothing was sent");
    expect(tokenRequests).toEqual([]);
    expect(JSON.parse(await browser.open(push))).toEqual({ v: "1", itemId });
    expect(push.headers.get("Content-Encoding")).toBe("aes128gcm");
    expect(push.headers.get("Urgency")).toBe("high");
    expect(Number(push.headers.get("TTL"))).toBeGreaterThan(604_000);

    const authorization = push.headers.get("Authorization") ?? "";
    const [, token = "", key = ""] = /^vapid t=(\S+), k=(\S+)$/.exec(authorization) ?? [];
    const answer = await exports.default.fetch(new Request("https://relay.test/v1/push/key"));
    expect(await answer.json()).toEqual({ publicKey: key });
    const { claims, signature, signed } = readJwt(token);
    expect(claims.aud).toBe("https://web.push.apple.com");
    expect(claims.exp - Date.now() / 1000).toBeLessThan(24 * 3600);
    const algorithm = { name: "ECDSA", namedCurve: "P-256", hash: "SHA-256" };
    const point = fromBase64Url(key) ?? new Uint8Array();
    const verifier = await crypto.subtle.importKey("raw", point, algorithm, false, ["verify"]);
    expect(await crypto.subtle.verify(algorithm, verifier, signature, signed)).toBe(true);
  });

  it("is only ever sent to a push service", async () => {
    const { pc, pushes } = await pcAndPhone();
    const { address } = await createBrowser();
    for (const endpoint of [
      "https://example.com/push",
      "http://web.push.apple.com/a",
      "https://web.push.apple.com.example.com/a",
      "https://web.push.apple.com:8443/a",
      "https://user@web.push.apple.com/a",
      "nonsense",
    ]) {
      await expect(register(pc, { ...address, endpoint } as PushAddress)).rejects.toThrow(
        "INVALID_MESSAGE",
      );
    }
    expect(pushes).toEqual([]);
  });
});

describe("who gets a push", () => {
  it("is neither the sender nor a connected device", async () => {
    const { pushes } = fakePushServices();
    const pc = await createSpace();
    const phone = await addDevice(pc);
    await register(pc, phoneAddress("p".repeat(22)));
    await register(phone, phoneAddress());
    await pc.sendText("hello");
    await phone.receive();
    await pc.channel.next("item.delivered");
    await runQueue(pc);
    expect(await queue(pc)).toEqual([]);
    expect(pushes).toEqual([]);
  });

  it("is not a device that the item is not for", async () => {
    const { pc, pushes } = await pcAndPhone();
    const other = await addDevice(pc);
    await pc.sendText("only for you", [other.id]);
    expect(await queue(pc)).toEqual([]);
    expect(pushes).toEqual([]);
  });

  it("is a device that looks connected but has not been heard of", async () => {
    const { pushes } = fakePushServices();
    const pc = await createSpace();
    const phone = await addDevice(pc);
    await register(phone, phoneAddress());
    await pc.sendText("hello");
    expect(await queue(pc)).toHaveLength(1);
    await runInDurableObject(spaceOf(pc), (_, state) => {
      for (const socket of state.getWebSockets()) {
        const attachment = socket.deserializeAttachment();
        if (attachment.deviceId === phone.id)
          socket.serializeAttachment({ ...attachment, heardAt: 0 });
      }
    });
    await runQueue(pc);
    await untilSent(pushes, 1);
  });

  it("is not the phone whose shortcut sent the item", async () => {
    const services = fakePushServices();
    const pc = await createSpace();
    const [iphone, android] = [await addDevice(pc), await addDevice(pc)];
    await pc.changeRoster({ inbox: await createInbox(pc.key) });
    const path = `/v1/spaces/${pc.spaceId}/inbox-tokens`;
    const { token } = await iphone.requestJson("POST", path, inboxTokenResponse);
    const browser = await createBrowser();
    await register(iphone, browser.address);
    await register(android, phoneAddress());
    await goOffline(iphone);
    await goOffline(android);
    const headers = { "X-Sharely-Token": token, "Content-Type": "text/plain" };
    const request = { method: "POST", path: "/v1/inbox", headers, body: "hi" } as const;
    const { itemId } = await requestJson(createRelay().transport, request, inboxResponse);
    await untilSent(services.pushes, 1);
    await untilIdle(pc);
    expect(services.pushes.map(itemOf)).toEqual([itemId]);
  });
});

describe("the queue", () => {
  it("puts what follows shortly after into one push, about the newest", async () => {
    const { pc, pushes } = await pcAndPhone();
    const first = await pc.sendText("1");
    await untilSent(pushes, 1);
    await untilIdle(pc);
    await pc.sendText("2");
    await pc.sendText("3");
    const last = await pc.sendText("4");
    expect(await queue(pc)).toHaveLength(1);
    await runQueue(pc);
    await untilIdle(pc);
    expect(pushes.map(itemOf)).toEqual([first.itemId, last.itemId]);
  });

  it("drops a push when the item was deleted or received meanwhile", async () => {
    const { pc, phone, pushes, answers } = await pcAndPhone();
    answers.push(answerWith(503), answerWith(503));
    const { itemId } = await pc.sendText("oops");
    await untilSent(pushes, 1);
    pc.channel.send({ type: "item.delete", itemId });
    await pc.channel.next("item.deleted");
    await runQueue(pc);
    expect(await queue(pc)).toEqual([]);
    expect(pushes).toHaveLength(1);

    const second = await pc.sendText("hello");
    await runQueue(pc);
    await untilSent(pushes, 2);
    await phone.connect();
    await phone.sync();
    phone.channel.send({ type: "item.ack", itemIds: [second.itemId] });
    await pc.channel.next("item.delivered");
    await goOffline(phone);
    await runQueue(pc);
    expect(await queue(pc)).toEqual([]);
    expect(pushes).toHaveLength(2);
  });

  it.each([
    ["no answer", noAnswer, 10_000],
    ["503", answerWith(503), 10_000],
    ["429 without a time", answerWith(429), 60_000],
    ["429", () => new Response("", { status: 429, headers: { "Retry-After": "300" } }), 300_000],
  ])("tries again after %s, but not too early", async (_, answer, waitMs) => {
    const { pc, pushes, answers } = await pcAndPhone();
    answers.push(answer);
    const before = Date.now();
    const { itemId } = await pc.sendText("hello");
    const isPlanned = async () => {
      const [row] = await queue(pc);
      expect(Number(row?.due_at) - before).toBeGreaterThanOrEqual(waitMs);
      expect(Number(row?.due_at) - before).toBeLessThan(waitMs * 1.5 + 5_000);
    };
    await vi.waitFor(isPlanned);
    // Another item does not bring it forward.
    await pc.sendText("more");
    await isPlanned();
    await runQueue(pc);
    await untilIdle(pc);
    expect(pushes).toHaveLength(2);
    expect(itemOf(pushes[1] ?? pushes[0] ?? expect.fail())).not.toBe(itemId);
  });

  it("gives up in the end and keeps the address", async () => {
    const { pc, phone, pushes, answers } = await pcAndPhone();
    for (let count = 0; count < 20; count++) answers.push(answerWith(500));
    await pc.sendText("hello");
    await untilSent(pushes, 1);
    for (let count = 0; count < 12; count++) await runQueue(pc);
    expect(pushes).toHaveLength(8);
    expect(await queue(pc)).toEqual([]);
    expect(await addresses(pc)).toEqual([{ device_id: phone.id }]);
  });

  it("waits longer each time", () => {
    expect([1, 2, 3, 8].map((attempts) => retryDelay(attempts, 0) / 1000)).toEqual([
      10, 20, 40, 1280,
    ]);
    expect(retryDelay(1, 1)).toBe(15_000);
  });
});

describe("addresses", () => {
  it.each([
    ["FCM: unregistered", null, () => fcmError(404, "UNREGISTERED")],
    ["FCM: invalid", null, () => fcmError(400, "INVALID_ARGUMENT")],
    ["Web Push: 404", createBrowser, answerWith(404)],
    ["Web Push: 410", createBrowser, answerWith(410)],
    ["Apple: not its address", createBrowser, () => appleError(400, "BadWebPushToken")],
    ["Apple: no such device", createBrowser, () => appleError(400, "BadDeviceToken")],
  ])("are not used again after %s", async (_, browser, answer) => {
    const { pc, pushes, answers } = await pcAndPhone((await browser?.())?.address);
    answers.push(answer);
    await pc.sendText("one");
    await untilSent(pushes, 1);
    await vi.waitFor(async () => expect(await addresses(pc)).toEqual([]));
    await pc.sendText("two");
    expect(await queue(pc)).toEqual([]);
    expect(pushes).toHaveLength(1);
  });

  it.each([
    ["FCM: wrong sender", null, () => fcmError(403, "SENDER_ID_MISMATCH")],
    ["FCM: not found, but for another reason", null, answerWith(404)],
    ["Web Push: refused", createBrowser, answerWith(403)],
    ["Apple: wrong request", createBrowser, () => appleError(400, "BadWebPushRequest")],
  ])("stay after a mistake of the relay (%s)", async (_, browser, answer) => {
    const { pc, phone, pushes, answers } = await pcAndPhone((await browser?.())?.address);
    answers.push(answer);
    await pc.sendText("one");
    await untilSent(pushes, 1);
    await untilIdle(pc);
    expect(await addresses(pc)).toEqual([{ device_id: phone.id }]);
  });

  it("go away with the device, or when it asks", async () => {
    const { pc, phone } = await pcAndPhone();
    await pc.removeDevice(phone.id);
    expect(await addresses(pc)).toEqual([]);
    await expect(register(phone, phoneAddress())).rejects.toThrow("DEVICE_REVOKED");

    const second = await addDevice(pc);
    await register(second, phoneAddress());
    await second.request("DELETE", "/push");
    expect(await addresses(pc)).toEqual([]);
    await register(second, phoneAddress());
    second.channel.send({ type: "device.leave" });
    await second.channel.closed;
    expect(await addresses(pc)).toEqual([]);
  });

  it("belong to one device", async () => {
    const { pc } = await pcAndPhone();
    const again = await addDevice(pc);
    await register(again, phoneAddress());
    expect(await addresses(pc)).toEqual([{ device_id: again.id }]);
  });

  it("need a token of the same space", async () => {
    const { pc } = await pcAndPhone();
    const stranger = await createSpace();
    const request = {
      method: "PUT",
      path: `/v1/spaces/${pc.spaceId}/push`,
      headers: { Authorization: `Bearer ${stranger.token}` },
      body: JSON.stringify(phoneAddress()),
    } as const;
    const answer = await stranger.relay.transport.request(request);
    expect(answer.ok && answer.value.status).toBe(401);
  });

  it("can be added to a space from before there were pushes", async () => {
    const pc = await createSpace();
    await runInDurableObject(spaceOf(pc), (_, state) => {
      for (const table of ["push_addresses", "push_queue", "push_tokens"]) {
        state.storage.sql.exec(`DROP TABLE ${table}`);
      }
    });
    await evictDurableObject(spaceOf(pc), { webSockets: "hibernate" });
    await register(pc, phoneAddress());
    expect(await addresses(pc)).toEqual([{ device_id: pc.id }]);
  });
});

it("cleans up on the same alarm", async () => {
  const { pc, pushes } = await pcAndPhone();
  await pc.sendText("hello");
  await untilSent(pushes, 1);
  await untilIdle(pc);
  const planned = await runInDurableObject(spaceOf(pc), (_, state) => state.storage.getAlarm());
  expect(planned).toBeGreaterThan(Date.now() + 6 * 24 * 60 * 60 * 1000);
});
