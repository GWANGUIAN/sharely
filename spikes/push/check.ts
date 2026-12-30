// node spikes/push/check.ts <address of the preview relay> android|doze|web|gone [count]
// A virtual PC sends items to a virtual phone that is offline. Its push address is a real one: the
// test app on the connected phone, or a browser that opens the page of this script.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import { addDevice, createWebTransport, VirtualDevice } from "../../packages/testing/src/index.ts";
import {
  createKey,
  openAccount,
  openDatabase,
  readPepper,
  revokeKey,
} from "../../tools/admin/src/index.ts";

const APP = "app.sharely.android";
const WEB_PORT = 4174;
/** Longer than the time in which the relay puts pushes together. */
const PAUSE_MS = 6_000;
const ARRIVAL_MS = 60_000;

interface Arrival {
  at: number;
  /** All that came with the push. */
  data: string;
}
interface Receiver {
  address: object;
  /** Makes sure that nothing of the app runs. */
  close(): Promise<void>;
  /** Resolves with the push that names this item. */
  arrival(itemId: string): Promise<Arrival>;
  stop(): void;
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function until<Value>(find: () => Value | null, ms: number, what: string): Promise<Value> {
  for (const end = Date.now() + ms; Date.now() < end; await pause(100)) {
    const found = find();
    if (found !== null) return found;
  }
  throw new Error(`${what}: nothing after ${ms / 1000} seconds`);
}

const adb = (...args: string[]) => execFileSync("adb", args, { encoding: "utf8" }).trim();
const logs = () => adb("logcat", "-d", "-v", "raw", "-s", "SharelyPush:I");
const isRunning = () => {
  try {
    return adb("shell", "pidof", APP) !== "";
  } catch {
    return false; // `pidof` fails when there is no such process.
  }
};

/** How far the clock of the phone is ahead of this one. The best of a few tries. */
function clockOffset(): number {
  const tries = Array.from({ length: 5 }, () => {
    const before = Date.now();
    const phone = Number(adb("shell", "date", "+%s.%N")) * 1000;
    const after = Date.now();
    return { error: (after - before) / 2, offset: phone - (before + after) / 2 };
  });
  const [best] = tries.sort((a, b) => a.error - b.error);
  if (!best) throw new Error("no clock");
  console.log(
    `clock of the phone: ${best.offset.toFixed(0)} ms ahead, ±${best.error.toFixed(0)} ms`,
  );
  return best.offset;
}

async function openAndroid(isDozing: boolean): Promise<Receiver> {
  adb("logcat", "-c");
  adb("shell", "pm", "grant", APP, "android.permission.POST_NOTIFICATIONS");
  adb("shell", "am", "start", "-S", "-W", "-n", `${APP}/app.sharely.spike.push.MainActivity`);
  const find = () => /registered (\S+)/.exec(logs())?.[1] ?? null;
  const installationId = await until(find, 20_000, "the address of the app");
  const offset = clockOffset();
  return {
    address: { kind: "fcm", installationId },
    async close() {
      adb("shell", "input", "keyevent", "HOME");
      // Like the system, `am kill` only ends apps that have been in the background for a moment.
      const isGone = () => {
        adb("shell", "am", "kill", APP);
        return isRunning() ? null : true;
      };
      await until(isGone, 30_000, "the end of the app");
      if (!isDozing) return;
      adb("shell", "input", "keyevent", "SLEEP");
      adb("shell", "dumpsys", "deviceidle", "force-idle");
      const state = adb("shell", "dumpsys", "deviceidle", "get", "deep");
      if (state !== "IDLE") throw new Error(`the phone does not doze: ${state}`);
    },
    arrival: (itemId) =>
      until(
        () => {
          const line = logs()
            .split("\n")
            .find((text) => text.includes(itemId));
          const [, at, data] = /^arrived (\d+) (.*)$/.exec(line?.trim() ?? "") ?? [];
          return at && data ? { at: Number(at) - offset, data } : null;
        },
        ARRIVAL_MS,
        "the push",
      ),
    stop: () => {
      if (isDozing) adb("shell", "dumpsys", "deviceidle", "unforce");
    },
  };
}

async function readText(request: IncomingMessage): Promise<string> {
  let text = "";
  for await (const chunk of request) text += chunk;
  return text;
}

async function openWeb(relay: string): Promise<Receiver> {
  const { publicKey } = await (await fetch(`${relay}/v1/push/key`)).json();
  const files: Record<string, string> = {
    "/": "index.html",
    "/app.js": "app.js",
    "/sw.js": "sw.js",
  };
  const arrivals: Arrival[] = [];
  let address: object | null = null;
  const server = createServer(async (request, response) => {
    const path = request.url ?? "/";
    if (request.method === "POST") {
      const body = JSON.parse(await readText(request));
      if (path === "/arrived") arrivals.push(body);
      if (path === "/opened") console.log(`page opened, permission: ${body.permission}`);
      if (path === "/failed") console.log(`no subscription: ${body.reason}`);
      if (path === "/subscribe") {
        address = { kind: "web-push", endpoint: body.endpoint, ...body.keys };
      }
      return response.writeHead(204).end();
    }
    if (path === "/key") return response.end(publicKey);
    const file = files[path];
    if (!file) return response.writeHead(404).end();
    const type = file.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8";
    response.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" });
    response.end(readFileSync(new URL(`web/${file}`, import.meta.url)));
  }).listen(WEB_PORT, "127.0.0.1");
  console.log(`open http://localhost:${WEB_PORT} and turn the notifications on`);
  const found = await until(() => address, 60 * 60_000, "the subscription of the browser");
  return {
    address: found,
    close: () => Promise.resolve(),
    arrival: (itemId) =>
      until(
        () => arrivals.find(({ data }) => data.includes(itemId)) ?? null,
        ARRIVAL_MS,
        "the push",
      ),
    stop: () => void server.close(),
  };
}

async function measure(pc: VirtualDevice, receiver: Receiver, count: number) {
  const times: number[] = [];
  for (let index = 0; index < count; index++) {
    await receiver.close();
    const item = await pc.seal({ kind: "text", text: `sharely push test ${index}` });
    const sentAt = Date.now();
    await pc.put(item);
    const { at, data } = await receiver.arrival(item.itemId);
    times.push(at - sentAt);
    console.log(`${index + 1}. ${Math.round(at - sentAt)} ms  ${data}`);
    if (index < count - 1) await pause(PAUSE_MS);
  }
  const sorted = times.sort((a, b) => a - b).map(Math.round);
  const median = sorted[Math.floor(sorted.length / 2)];
  console.log(
    `${count}/${count} arrived. fastest ${sorted[0]}, median ${median}, slowest ${sorted.at(-1)} ms`,
  );
}

/** Addresses that the services have never given out. The log of the relay shows what they say. */
async function sendToNobody(pc: VirtualDevice) {
  const keys = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
    "deriveBits",
  ]);
  const point = Buffer.from(await crypto.subtle.exportKey("raw", keys.publicKey));
  const browser = {
    kind: "web-push",
    p256dh: point.toString("base64url"),
    auth: Buffer.alloc(16, 7).toString("base64url"),
  };
  const nobody = randomBytes(60).toString("base64url");
  for (const wrong of [
    { kind: "fcm", installationId: `c${randomBytes(16).toString("base64url").slice(1)}` },
    { ...browser, endpoint: `https://fcm.googleapis.com/fcm/send/${nobody}` },
    { ...browser, endpoint: `https://web.push.apple.com/${nobody}` },
  ]) {
    const phone = await addDevice(pc);
    await phone.request("PUT", "/push", JSON.stringify(wrong));
    phone.disconnect();
    await pause(1_000);
    // The second one shows whether the relay still uses the address.
    for (let count = 0; count < 2; count++) {
      await pc.sendText("sharely push test");
      await pause(PAUSE_MS);
    }
    await pc.removeDevice(phone.id);
    console.log(`two items for ${"endpoint" in wrong ? wrong.endpoint.slice(0, 34) : "fcm"}`);
  }
}

const [address = "", kind, count = "10"] = process.argv.slice(2);
if (!address.includes("sharely-relay-preview")) throw new Error("only for the preview relay");
const pepper = readPepper("preview");
if (!pepper) throw new Error("the pepper of the preview relay is not on this computer");
const query = await openDatabase(await openAccount(), "preview");
async function openReceiver(): Promise<Receiver | null> {
  if (kind === "gone") return null;
  return kind === "web" ? openWeb(address) : openAndroid(kind === "doze");
}
const receiver = await openReceiver();
const relay = { transport: createWebTransport(address), audience: "sharely-relay-preview" };
const { id, key } = await createKey(query, pepper, { memo: "push test", uses: 1, days: 1 });
const pc = await VirtualDevice.createSpace(relay, key);
await pc.connect();
try {
  if (!receiver) {
    await sendToNobody(pc);
  } else {
    const phone = await addDevice(pc);
    await phone.request("PUT", "/push", JSON.stringify(receiver.address));
    phone.disconnect();
    await pause(1_000);
    await measure(pc, receiver, Number(count));
    await pc.removeDevice(phone.id);
  }
} finally {
  pc.channel.send({ type: "device.leave" });
  await pc.channel.closed;
  await revokeKey(query, id);
  receiver?.stop();
}
