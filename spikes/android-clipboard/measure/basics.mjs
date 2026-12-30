// Usage: node basics.mjs <serial> <x,y of target> <count> [step ...]
// Measures the paths that need no special permission. Turn the accessibility service off first.
import { Device, PACKAGE } from "./device.mjs";

const [serial, target, countText, ...chosen] = process.argv.slice(2);
const count = Number(countText);
const tap = (at) => `input tap ${at.replace(",", " ")}`;
const device = new Device(serial);
const { events } = device;
await device.followLog();
await device.servePage(8790);
let id = (Math.floor(Date.now() / 1000) % 9000) * 100;
const marker = () => String(id).padStart(6, "0");

async function page(mode) {
  const mark = events.mark();
  id++;
  device.show(mode, id);
  if (!(await events.find(mark, (e) => e.kind === "ready" && e.id === id, 8000))) {
    throw new Error("The page did not answer");
  }
}

/** Pastes into the browser, which proves the system clipboard really changed. */
async function pasted() {
  let paste = null;
  // The browser ignores the key while another window is closing, so ask until it answers.
  for (let attempt = 0; attempt < 3 && !paste; attempt++) {
    const mark = events.mark();
    await device.shell(`${tap(target)}; sleep 0.3; input keyevent 279`);
    paste = await events.find(mark, (e) => e.kind === "paste", 1000);
  }
  const ok = paste?.text === `SPK${marker()}Q`;
  if (!ok)
    console.log(
      `  paste: ${paste ? `different content (${paste.text.length} characters, test marker ${paste.text.match(/SPK\d+Q/)?.[0]}), expected ${marker()}` : "no event"}`,
    );
  return ok;
}

/** Looks only for the test notification. Nothing else on the panel is kept or printed. */
async function tapNotification() {
  await device.shell("cmd statusbar expand-notifications; sleep 1.5");
  const screen = await device.shell(
    "uiautomator dump /sdcard/spk.xml >/dev/null; cat /sdcard/spk.xml; rm /sdcard/spk.xml",
  );
  const node = screen.match(/<node[^>]*Sharely 실험 알림[^>]*>/)?.[0];
  const bounds = node?.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
  if (!bounds) return false;
  const [left, top, right, bottom] = bounds.slice(1).map(Number);
  await device.shell(`input tap ${(left + right) >> 1} ${(top + bottom) >> 1}`);
  return true;
}

const stop = () => device.shell(`am force-stop ${PACKAGE}`);
// The system only kills a process it already considers idle, a few seconds after its last work.
const kill = () => device.shell(`sleep 3; am make-uid-idle ${PACKAGE}; am kill ${PACKAGE}`);
const front = async () =>
  (await device.shell("dumpsys window | grep mCurrentFocus")).match(/ ([\w.]+)\//)?.[1];

const steps = {
  "write-warm": async () => {
    await page("paste");
    await device.command("write", id);
    return pasted();
  },
  "write-cold": async () => {
    await page("paste");
    await stop();
    const mark = events.mark();
    await device.command("write", id);
    const wrote = await events.find(mark, (e) => e.kind === "wrote");
    return (await pasted()) && Number(wrote?.age) < 3000;
  },
  "notification-copy": (trial) => notification("notify-copy", trial),
  "notification-open": (trial) => notification("notify-open", trial),
  tile: async () => {
    await device.shell("cmd statusbar collapse; sleep 0.8");
    await page("icon");
    const copy = events.mark();
    // A closing keyboard can move the button away from the first tap.
    let copied = null;
    for (let attempt = 0; attempt < 3 && !copied; attempt++) {
      await device.shell(tap(target));
      copied = await events.find(copy, (e) => e.kind === "copy", 1000);
    }
    if (!copied) throw new Error("No copy");
    await device.shell(
      `cmd statusbar expand-settings; sleep 1; cmd statusbar click-tile ${PACKAGE}/.ReadTileService`,
    );
    return Boolean(
      await events.find(copy, (e) => e.why === "tile" && e.result === `marker:${marker()}`),
    );
  },
};

async function notification(command, trial) {
  await page("paste");
  const browser = await front();
  await device.command(command, id);
  // Every other tap starts the process from nothing.
  if (trial % 2) await kill();
  const mark = events.mark();
  if (!(await tapNotification())) return false;
  const wrote = await events.find(mark, (e) => e.kind === "wrote");
  const back = await events.find(mark, (e) => e.kind === "window-focus", 2000);
  const inFront = await front();
  const ok = Boolean(wrote) && (await pasted());
  if (!ok || inFront !== browser) {
    console.log(
      `  ${command} #${trial}: wrote=${Boolean(wrote)} returned=${Boolean(back)} front=${inFront} pasted=${ok}`,
    );
  }
  return ok;
}

await device.openPage(8790);
await page("paste");
for (const name of chosen.length ? chosen : Object.keys(steps)) {
  let good = 0;
  const from = events.mark();
  const start = Date.now();
  for (let trial = 0; trial < count; trial++) if (await steps[name](trial)) good++;
  const ages = events
    .since(from)
    .filter((e) => e.kind === "wrote")
    .map((e) => Number(e.age));
  const cold = ages.filter((age) => age < 3000).length;
  console.log(
    `${serial} ${name}: ${good}/${count} (fresh process ${cold}, ${Math.round((Date.now() - start) / count)}ms each)`,
  );
}
device.close();
