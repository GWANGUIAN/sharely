// Usage: node measure.mjs <serial> <text|field|button|icon> <count> <x,y of copy> <x,y of word> [gap ms]
// The gap is the least time between two copies: Samsung drops repeated toasts within a few seconds.
// Copies in a real browser, then checks that the test app read exactly that copy.
import { setTimeout as sleep } from "node:timers/promises";
import { Device } from "./device.mjs";

const [serial, mode, countText, copyAt, wordAt, gapText = "0"] = process.argv.slice(2);
const port = 8700 + (Number(serial.replace(/\D/g, "")) % 90);
const tap = (at) => `input tap ${at.replace(",", " ")}`;
const press = (at) => `input swipe ${`${at},${at}`.replaceAll(",", " ")} 1000`;
const median = (values) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];

const device = new Device(serial);
const { events } = device;
await device.followLog();
await device.servePage(port);
const firstId = (Math.floor(Date.now() / 1000) % 9000) * 100;

async function next(id) {
  const mark = events.mark();
  device.show(mode, id);
  if (!(await events.find(mark, (e) => e.kind === "ready" && e.id === id, 8000))) {
    throw new Error("The page did not answer. Is the browser in front?");
  }
}

/** Repeats the gesture until the page itself confirms a copy, so missed taps are not counted. */
async function copy() {
  for (let attempt = 1; attempt <= 4; attempt++) {
    const mark = events.mark();
    if (mode === "text" || mode === "field") {
      if (attempt > 1) await device.shell(`${tap("900,1100")}; sleep 0.4`);
      await device.shell(press(wordAt));
      if (!(await events.find(mark, (e) => e.kind === "selected" && e.length === 10, 1500)))
        continue;
    }
    // The toolbar has no page event, and on the phone "translate" joins it late and moves the copy
    // button. A tap that misses is retried by this loop and never counted as a copy.
    const settle =
      mode === "button" || mode === "icon" ? 0 : serial.startsWith("emulator") ? 1 : 1.8;
    await device.shell(`sleep ${settle}; ${tap(copyAt)}`);
    const copied = await events.find(mark, (e) => e.kind.startsWith("copy"), 1000);
    if (copied) return { copied, attempt };
  }
  const recent = events.all
    .slice(-12)
    .map((e) => `${e.kind}${e.length ?? e.id ?? ""}`)
    .join(" ");
  throw new Error(`Could not make the browser copy. Last events: ${recent}`);
}

device.show(mode, firstId);
await device.openPage(port);
await next(firstId + 1);
if (mode === "field") {
  await device.shell(tap(wordAt));
  await events.find(0, (e) => e.kind === "viewport", 3000);
}

const rows = [];
let lastCopy = 0;
for (let trial = 0; trial < Number(countText); trial++) {
  const id = firstId + 2 + trial;
  await next(id);
  const wait = lastCopy + Number(gapText) - Date.now();
  if (wait > 0) await sleep(wait);
  const keyboardBefore = mode === "field" && (await device.keyboardShown());
  const mark = events.mark();
  const { copied, attempt } = await copy();
  const sinceLast = copied.time - lastCopy;
  lastCopy = copied.time;
  const expected = `marker:${String(id).padStart(6, "0")}`;
  const read = await events.find(mark, (e) => e.kind === "read" && e.result === expected);
  const after = events.since(mark);
  rows.push({
    ok: Boolean(read),
    attempt,
    sinceLast,
    copied: copied.kind,
    signals:
      after
        .filter((e) => e.kind === "signal")
        .map((e) => e.from)
        .join("+") || "none",
    result: read?.result ?? after.findLast((e) => e.kind === "read")?.result ?? "no-read",
    total: Number(read?.total),
    windowBlur: after.some((e) => e.kind === "window-blur"),
    fieldBlur: after.some((e) => e.kind === "field-blur"),
    resized: after.some((e) => e.kind === "viewport"),
    keyboardBefore,
    keyboardAfter: mode === "field" && (await device.keyboardShown()),
  });
}

rows[0].sinceLast = Number.POSITIVE_INFINITY;
const count = (matches) => rows.filter(matches).length;
const groups = (key) =>
  Object.entries(Object.groupBy(rows, (r) => String(r[key])))
    .map(([k, v]) => `${k}=${v.length}`)
    .join(" ");
console.log(`${serial} ${mode}: ${count((r) => r.ok)}/${rows.length}`);
console.log(`  signals: ${groups("signals")}`);
console.log(
  `  page copy: ${groups("copied")} (gesture repeated in ${count((r) => r.attempt > 1)})`,
);
console.log(`  median time between copies ${median(rows.map((r) => r.sinceLast))}ms`);
console.log(`  read time: median ${median(rows.filter((r) => r.ok).map((r) => r.total))}ms`);
console.log(
  `  page lost focus ${count((r) => r.windowBlur)}, field lost focus ${count((r) => r.fieldBlur)}, page resized ${count((r) => r.resized)}`,
);
if (mode === "field") {
  console.log(
    `  keyboard: before ${count((r) => r.keyboardBefore)}, after ${count((r) => r.keyboardAfter)}`,
  );
}
for (const row of rows.filter((r) => !r.ok).slice(0, 5))
  console.log("  failed:", JSON.stringify(row));
device.close();
