// One virtual device in its own process. It takes orders and reports what happens: as messages for
// measure.ts, or as lines of JSON for the measuring tool of the Windows app.
import { createInterface } from "node:readline";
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
  | { do: "memory" }
  | { do: "quit" };

export type Report =
  | { type: "ready" }
  | { type: "text"; text: string; at: number }
  | {
      type: "file";
      id: string;
      name: string;
      isReceived: boolean;
      /** The first report about this file. */
      isNew: boolean;
      step: string;
      transferred: number;
      ref: string | null;
      at: number;
    }
  /** Another device has what this one sent. */
  | { type: "delivered" }
  | {
      type: "memory";
      startBytes: number;
      peakBytes: number;
      peakBuffers: number;
      usedBuffers: number;
    };

const [, , folder = "", address = ""] = process.argv;
const report = (message: Report) => {
  if (process.send) process.send(message);
  else console.log(JSON.stringify(message));
};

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
/** What it already had is no news. */
const told = new Set(client.items.get().map(({ itemId }) => itemId));
const seen = new Set(told);
client.items.subscribe(() => {
  const at = Date.now();
  for (const { itemId, body, state, direction } of client.items.get()) {
    if (state.step === "sent" && state.deliveredTo.length > 0 && !told.has(itemId)) {
      told.add(itemId);
      report({ type: "delivered" });
    }
    if (body.kind === "text" && direction === "received" && !told.has(itemId)) {
      told.add(itemId);
      report({ type: "text", text: body.text, at });
    } else if (body.kind === "file" || body.kind === "image") {
      const transferred = "transferred" in state ? state.transferred : 0;
      const isReceived = direction === "received";
      const { name, ref } = body;
      const isNew = !seen.has(itemId);
      seen.add(itemId);
      report({
        type: "file",
        id: itemId,
        name,
        isReceived,
        isNew,
        step: state.step,
        transferred,
        ref,
        at,
      });
    }
  }
});

async function follow(order: Order) {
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
      return;
    case "quit":
      process.exit();
  }
}
if (process.send) process.on("message", follow);
else {
  createInterface({ input: process.stdin })
    .on("line", (line) => void follow(JSON.parse(line)))
    .on("close", () => process.exit());
}
const settings = await client.updateSettings({ autoDownloadBytes: Number.MAX_SAFE_INTEGER });
if (!settings.ok) throw new Error(settings.error);
client.start();
