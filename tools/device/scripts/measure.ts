// pnpm --filter @sharely/device measure <preview|production> <address> [megabytes]
// Two virtual devices in processes of their own measure how fast texts arrive, and send a file that
// is cut off five times. The space and the registration key are gone afterwards.
import { type ChildProcess, fork } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createKey,
  ENVIRONMENTS,
  openAccount,
  openDatabase,
  readPepper,
  revokeKey,
} from "@sharely/admin";
import { createSpace, joinSpace, openClient } from "@sharely/client";
import { CHUNK_BYTES } from "@sharely/core";
import { openDevice } from "../src/device.ts";
import { relayAt } from "../src/relay.ts";
import { until } from "../src/until.ts";
import type { Order, Report } from "./peer.ts";

const MIB = 1024 ** 2;
const TEXTS = 30;
/** Then it gives up, but still cleans up. */
const LIMIT_MS = 20 * 60_000;
/** How a transfer is broken, and how much of it is done by then. */
const UPLOAD_CUTS = [
  { at: 0.2, how: "kill" },
  { at: 0.5, how: "network" },
  { at: 0.8, how: "kill" },
] as const;
const DOWNLOAD_CUTS = [
  { at: 0.3, how: "kill" },
  { at: 0.7, how: "network" },
] as const;

function unwrap<Value>(result: { ok: true; value: Value } | { ok: false; error: unknown }): Value {
  if (!result.ok) throw new Error(String(result.error));
  return result.value;
}

/** A virtual device in another process, which can be killed and started again. */
class Peer {
  readonly #folder: string;
  readonly #address: string;
  readonly #listeners = new Set<(report: Report) => void>();
  readonly memory: Extract<Report, { type: "memory" }>[] = [];
  #process: ChildProcess | null = null;

  constructor(folder: string, address: string) {
    this.#folder = folder;
    this.#address = address;
  }

  async start() {
    const path = fileURLToPath(new URL("peer.ts", import.meta.url));
    const child = fork(path, [this.#folder, this.#address], { execArgv: ["--expose-gc"] });
    this.#process = child;
    child.on("message", (report: Report) => {
      for (const listener of this.#listeners) listener(report);
    });
    await this.next((report) => report.type === "ready");
  }

  order(order: Order) {
    this.#process?.send(order);
  }

  watch(listener: (report: Report) => void) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  next<Picked>(pick: (report: Report) => Picked | false): Promise<Picked> {
    return new Promise((resolve, reject) => {
      const child = this.#process;
      const onExit = () => finish(() => reject(new Error("a device ended by itself")));
      const listener = (report: Report) => {
        const picked = pick(report);
        if (picked !== false) finish(() => resolve(picked));
      };
      const finish = (settle: () => void) => {
        this.#listeners.delete(listener);
        child?.off("exit", onExit);
        settle();
      };
      this.#listeners.add(listener);
      child?.once("exit", onExit);
    });
  }

  async noteMemory() {
    const noted = this.next((report) => report.type === "memory" && report);
    this.order({ do: "memory" });
    this.memory.push(await noted);
  }

  /** Ends at once, without a chance to save or say anything. */
  async kill() {
    const child = this.#process;
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const ended = new Promise((resolve) => child.once("exit", resolve));
    child.kill("SIGKILL");
    await ended;
  }
}

async function hashOf(path: string) {
  const hash = createHash("sha256");
  for await (const part of createReadStream(path)) hash.update(part);
  return hash.digest("hex");
}

async function writeRandomFile(path: string, bytes: number) {
  const file = await open(path, "w");
  try {
    for (let left = bytes; left > 0; left -= 4 * MIB) {
      await file.write(randomBytes(Math.min(left, 4 * MIB)));
    }
  } finally {
    await file.close();
  }
}

/** Creates a space with two devices, by the link of the QR code. */
async function createDevices(folders: readonly [string, string], address: string, key: string) {
  const [first, second] = folders.map((folder) =>
    openDevice(folder, relayAt(address), (problem) => console.error("problem:", problem.kind)),
  );
  if (!first || !second) throw new Error("two folders are needed");
  const device = { name: "measure 1", kind: "windows" } as const;
  unwrap(await createSpace(first.ports, { registrationKey: key, device }));
  const client = unwrap(await openClient(first.ports));
  client.start();
  await until(client.connection, ({ step }) => step === "ready");
  const invitation = client.invite();
  const from = await until(invitation.state, (state) => state.step === "showing" && state.link);
  const joining = joinSpace(second.ports, { from, device: { ...device, name: "measure 2" } });
  await until(joining.state, (state) => {
    if (state.step === "failed") throw new Error(state.reason);
    return state.step === "joined";
  });
  await until(invitation.state, ({ step }) => step === "added");
  client.close();
  first.close();
  second.close();
}

/** Ends the space: takes the other device out, then leaves as the last one. */
async function deleteSpace(folder: string, address: string) {
  const device = openDevice(folder, relayAt(address), () => undefined);
  try {
    const opened = await openClient(device.ports);
    if (!opened.ok) return console.log("no space was made");
    const client = opened.value;
    client.start();
    await until(client.connection, ({ step }) => step === "ready");
    for (const { deviceId } of client.devices.get()) {
      if (deviceId !== client.deviceId) unwrap(await client.removeDevice(deviceId));
    }
    unwrap(await client.leave());
    console.log("the test space is gone");
  } finally {
    device.close();
  }
}

async function measureTexts(sender: Peer, receiver: Peer) {
  const times: number[] = [];
  for (let count = 0; count < TEXTS; count++) {
    const text = `measure ${count}`;
    const arrival = receiver.next((report) =>
      report.type === "text" && report.text === text ? report.at : false,
    );
    const start = Date.now();
    sender.order({ do: "send-text", text });
    times.push((await arrival) - start);
  }
  times.sort((a, b) => a - b);
  const at = (share: number) => times[Math.floor(share * (times.length - 1))];
  console.log(`text arrives after: median ${at(0.5)} ms, 90% ${at(0.9)} ms, longest ${at(1)} ms`);
}

type Cut = { at: number; how: "kill" | "network" };

/** Follows a transfer to its end and breaks it on the way. Returns the finished file and seconds. */
async function transfer(
  peer: Peer,
  running: string,
  end: string,
  bytes: number,
  cuts: readonly Cut[],
) {
  const start = Date.now();
  let last = { at: start, transferred: 0 };
  let longest = { ms: 0, transferred: 0 };
  const stopWatching = peer.watch((report) => {
    if (report.type !== "file" || report.step !== running) return;
    if (report.transferred === last.transferred) return;
    const ms = report.at - last.at;
    if (last.transferred > 0 && ms > longest.ms) longest = { ms, transferred: last.transferred };
    last = report;
  });
  for (const { at, how } of cuts) {
    const reached = await peer.next(
      (report) =>
        report.type === "file" &&
        report.step === running &&
        report.transferred >= at * bytes &&
        report.transferred,
    );
    await peer.noteMemory();
    console.log(`  ${how} at ${Math.round(reached / MIB)} MiB`);
    if (how === "network") {
      peer.order({ do: "cut" });
      continue;
    }
    await peer.kill();
    const resumed = peer.start();
    await resumed;
  }
  const ref = await peer.next((report) => {
    if (report.type !== "file") return false;
    if (report.step === "failed") throw new Error("the transfer failed");
    return report.step === end && { path: report.ref };
  });
  stopWatching();
  await peer.noteMemory();
  const pause = `${(longest.ms / 1000).toFixed(1)} s at ${Math.round(longest.transferred / MIB)} MiB`;
  const seconds = (Date.now() - start) / 1000;
  const speed = bytes / MIB / seconds;
  console.log(`  ${seconds.toFixed(1)} s, ${speed.toFixed(1)} MiB/s with ${cuts.length} cuts`);
  console.log(`  longest time without a new chunk: ${pause}`);
  return ref.path;
}

function showMemory(name: string, { memory }: Peer) {
  const growth = Math.max(...memory.map(({ startBytes, peakBytes }) => peakBytes - startBytes));
  const buffers = Math.max(...memory.map(({ peakBuffers }) => peakBuffers));
  const used = Math.max(...memory.map(({ usedBuffers }) => usedBuffers));
  const chunks = (bytes: number) =>
    `${Math.round(bytes / MIB)} MiB (${(bytes / CHUNK_BYTES).toFixed(1)} chunks)`;
  console.log(`${name}: process grew by ${chunks(growth)}, buffers up to ${chunks(buffers)}`);
  console.log(`  buffers in use ${chunks(used)}`);
}

async function measure(folder: string, address: string, key: string, bytes: number) {
  const folders = [join(folder, "1"), join(folder, "2")] as const;
  const sender = new Peer(folders[0], address);
  const receiver = new Peer(folders[1], address);
  const giveUp = setTimeout(() => {
    console.error("this takes too long");
    void Promise.all([sender.kill(), receiver.kill()]);
  }, LIMIT_MS);
  try {
    await createDevices(folders, address, key);
    await Promise.all([sender.start(), receiver.start()]);
    await measureTexts(sender, receiver);

    const path = join(folder, "large.bin");
    await writeRandomFile(path, bytes);
    console.log(`upload of ${bytes / MIB} MiB`);
    const downloaded = transfer(receiver, "downloading", "received", bytes, DOWNLOAD_CUTS);
    // Its failure counts once the upload is done.
    downloaded.catch(() => undefined);
    sender.order({ do: "send-file", path });
    await transfer(sender, "uploading", "sent", bytes, UPLOAD_CUTS);
    console.log("download, counted from the start of the upload");
    const received = await downloaded;
    const [sent, got] = await Promise.all([hashOf(path), hashOf(received ?? "")]);
    if (sent !== got) throw new Error("the file is not the same");
    console.log(`the file is the same: SHA-256 ${got}`);
    showMemory("sender", sender);
    showMemory("receiver", receiver);
  } finally {
    clearTimeout(giveUp);
    await Promise.all([sender.kill(), receiver.kill()]);
    await deleteSpace(folders[0], address);
  }
}

const environment = ENVIRONMENTS.find((name) => name === process.argv[2]);
const address = process.argv[3];
const bytes = Number(process.argv[4] ?? 500) * MIB;
if (!environment || !address) throw new Error("say which relay: production <address>");
const pepper = readPepper(environment);
if (!pepper) throw new Error(`run first: pnpm --filter @sharely/relay secrets ${environment}`);
const query = await openDatabase(await openAccount(), environment);
const { id, key } = await createKey(query, pepper, { memo: "measurement", uses: 1, days: 1 });
const folder = await mkdtemp(join(tmpdir(), "sharely-measure-"));
try {
  await measure(folder, address, key, bytes);
} finally {
  await revokeKey(query, id);
  await rm(folder, { recursive: true, maxRetries: 5 });
}
