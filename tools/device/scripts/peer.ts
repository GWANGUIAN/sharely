// One virtual device in its own process, for measure.ts. It takes orders and reports what happens.
import { openClient, type SharelyClient } from "@sharely/client";
import { systemClock } from "@sharely/platform";
import { createFaultyNetwork } from "@sharely/testing";
import { openDevice } from "../src/device.ts";
import { relayAt } from "../src/relay.ts";

export type Order =
  | { do: "send-text"; text: string }
  | { do: "send-file"; path: string }
  /** Breaks every connection and request at once. */
  | { do: "cut" }
  | { do: "memory" };

export type Report =
  | { type: "ready" }
  | { type: "text"; text: string; at: number }
  | { type: "file"; step: string; transferred: number; ref: string | null; at: number }
  | {
      type: "memory";
      startBytes: number;
      peakBytes: number;
      peakBuffers: number;
      usedBuffers: number;
    };

const [, , folder = "", address = ""] = process.argv;
const report = (message: Report) => process.send?.(message);

const relay = relayAt(address);
const network = createFaultyNetwork(relay.transport, {
  clock: systemClock,
  random: Math.random,
  latencyMs: [0, 0],
});
const device = openDevice(folder, { ...relay, transport: network }, (problem) => {
  console.error("problem:", problem.kind === "unexpected" ? problem.error : problem);
});
const opened = await openClient(device.ports);
if (!opened.ok) throw new Error(opened.error);
const client: SharelyClient = opened.value;

const startBytes = process.memoryUsage().rss;
let peakBytes = startBytes;
let peakBuffers = 0;
setInterval(() => {
  const { rss, arrayBuffers } = process.memoryUsage();
  peakBytes = Math.max(peakBytes, rss);
  peakBuffers = Math.max(peakBuffers, arrayBuffers);
}, 50);

client.connection.subscribe(() => {
  if (client.connection.get().step === "ready") report({ type: "ready" });
});
const told = new Set<string>();
client.items.subscribe(() => {
  const at = Date.now();
  for (const { itemId, body, state, direction } of client.items.get()) {
    if (body.kind === "text" && direction === "received" && !told.has(itemId)) {
      told.add(itemId);
      report({ type: "text", text: body.text, at });
    } else if (body.kind === "file") {
      const transferred = "transferred" in state ? state.transferred : 0;
      report({ type: "file", step: state.step, transferred, ref: body.ref, at });
    }
  }
});

process.on("message", async (order: Order) => {
  switch (order.do) {
    case "send-text": {
      const sent = await client.sendText(order.text);
      if (!sent.ok) throw new Error(sent.error);
      return;
    }
    case "send-file": {
      const file = await device.ports.files.open(order.path);
      if (!file.ok) throw new Error(file.error);
      const sent = await client.sendFile(file.value);
      if (!sent.ok) throw new Error(sent.error);
      return;
    }
    case "cut":
      return network.cut();
    case "memory":
      // The peaks include what the garbage collector has not got to yet. This is what is in use.
      globalThis.gc?.();
      report({
        type: "memory",
        startBytes,
        peakBytes,
        peakBuffers,
        usedBuffers: process.memoryUsage().arrayBuffers,
      });
  }
});
const settings = await client.updateSettings({ autoDownloadBytes: Number.MAX_SAFE_INTEGER });
if (!settings.ok) throw new Error(settings.error);
client.start();
