// pnpm --filter @sharely/device capture <windows|android> <ko|en> <output folder>
// Fills the real app with example content and takes pictures of it, for the landing page and the
// README. Runs its own relay on this computer. Installed apps and their content stay untouched.
// Android needs an unlocked phone on USB, and JAVA_HOME.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createSpace, joinSpace, openClient, type SharelyClient } from "@sharely/client";
import type { DeviceKind, Result } from "@sharely/core";
import { pictureOf, translator } from "@sharely/i18n";
import { openDevice } from "../../src/device.ts";
import { relayAt } from "../../src/relay.ts";
import { until } from "../../src/until.ts";
import { type CaptureLocale, captureContent, type DeviceRole } from "./content.ts";
import { startDesktop } from "./desktop.ts";
import type { AppPage } from "./page.ts";
import { startPhone } from "./phone.ts";
import { startRelay } from "./relay.ts";

/** Parts of landing-hero.png: what is sent, and the small version that the app would make of it. */
const COVER = readFileSync(new URL("cover.png", import.meta.url));
const PREVIEW = readFileSync(new URL("cover-preview.webp", import.meta.url)).toString("base64url");

function unwrap<Value>(result: Result<Value, unknown>): Value {
  if (!result.ok) throw new Error(String(result.error));
  return result.value;
}

/** The Windows app saves into the real downloads folder of this person. Removes only what is new. */
function watchDownloads(names: readonly string[]) {
  const folder = join(homedir(), "Downloads");
  const before = new Set(readdirSync(folder));
  return async () => {
    for (const name of readdirSync(folder)) {
      const isOurs = names.some((own) => name.startsWith(own.replace(/\.\w+$/, "")));
      if (isOurs && !before.has(name)) await rm(join(folder, name));
    }
  };
}

/** Connects the app the way a person does: six digits, three pictures, yes. */
async function connect(page: AppPage, host: SharelyClient, name: string, locale: CaptureLocale) {
  const text = translator(locale);
  const invitation = host.invite();
  const code = await until(invitation.state, (state) => state.step === "showing" && state.code);
  await page.enter("input", code);
  const choices = await until(
    invitation.state,
    (state) => state.step === "comparing" && state.choices,
  );
  const shown = await page.until("the pictures", () => {
    const all = [...document.querySelectorAll("span.text-display")];
    return all.length > 0 && all.map(({ textContent }) => textContent);
  });
  const match = choices.find((set) =>
    set.every((number, index) => pictureOf(number, locale).emoji === shown[index]),
  );
  await invitation.choose(match ?? null);
  await page.press(text("pictures.yes"));
  await until(invitation.state, (state) => {
    if (state.step === "failed") throw new Error(`not connected: ${state.reason}`);
    return state.step === "added";
  });
  await page.press(text("joined.rename"));
  await page.enter("input", name);
  await until(host.devices, (devices) => devices.some((device) => device.name === name));
}

type Platform = "windows" | "android";
/** The page of the Windows app may only talk to the first. The other lets both run at once. */
const PORTS: Record<Platform, number> = { windows: 8787, android: 8788 };

async function run(platform: Platform, locale: CaptureLocale, output: string, folder: string) {
  const content = captureContent[locale];
  const text = translator(locale);
  const own: DeviceRole = platform === "windows" ? "pc" : "phone";
  const relay = await startRelay(folder, PORTS[platform]);
  const closers: (() => unknown)[] = [relay.stop];
  try {
    const open = (role: DeviceRole) => {
      const device = openDevice(join(folder, role), relayAt(relay.address), ({ kind }) =>
        console.error("problem:", kind),
      );
      closers.push(device.close);
      return device.ports;
    };
    const online = async (ports: ReturnType<typeof open>) => {
      const client = unwrap(await openClient(ports));
      closers.push(() => client.close());
      client.start();
      await until(client.connection, ({ step }) => step === "ready");
      return client;
    };
    const kinds: Record<DeviceRole, DeviceKind> = { pc: "windows", mac: "macos", phone: "android" };
    const deviceOf = (role: DeviceRole) => ({ name: content.names[role], kind: kinds[role] });

    const macPorts = open("mac");
    const { registrationKey } = relay;
    unwrap(await createSpace(macPorts, { registrationKey, device: deviceOf("mac") }));
    const mac = await online(macPorts);
    const third = own === "pc" ? "phone" : "pc";
    const thirdPorts = open(third);
    const invitation = mac.invite();
    const from = await until(invitation.state, (state) => state.step === "showing" && state.link);
    const joining = joinSpace(thirdPorts, { from, device: deviceOf(third) });
    await until(joining.state, ({ step }) => step === "joined");
    await until(invitation.state, ({ step }) => step === "added");
    const others = { mac: { client: mac, ports: macPorts } };
    const thirdDevice = { client: await online(thirdPorts), ports: thirdPorts };

    const files = content.items.flatMap((item) => ("file" in item ? [item.file] : []));
    if (own === "pc") closers.push(watchDownloads(files));
    const start = own === "pc" ? startDesktop : startPhone;
    const app = await start(folder, relay.address, locale);
    closers.push(app.stop);
    const { page } = app;
    await connect(page, mac, content.names[own], locale);
    // The first screen offers to practice, unless another Sharely has the shortcuts already.
    const skip = text("practice.skip");
    if (await page.run((name) => document.body.textContent.includes(name), skip))
      await page.press(skip);

    for (const [index, item] of content.items.entries()) {
      if (item.from === own && "text" in item) {
        if (own === "phone") await page.press(text("compose.write"));
        await page.enter("textarea", item.text);
      } else {
        // A file of the app itself would need the window of the system for choosing it.
        const { client, ports } = item.from === third ? thirdDevice : others.mac;
        if ("text" in item) {
          const isLink = item.text.startsWith("https://");
          unwrap(await (isLink ? client.sendLink(item.text) : client.sendText(item.text)));
        } else {
          const path = join(folder, item.file);
          const isPicture = item.file.endsWith(".png");
          writeFileSync(path, isPicture ? COVER : Buffer.alloc(248_000));
          const options = isPicture ? { preview: PREVIEW } : {};
          unwrap(await client.sendFile(unwrap(await ports.files.open(path)), options));
        }
      }
      await until(
        mac.items,
        (items) =>
          items.length === index + 1 &&
          items.every(({ state }) => state.step === "sent" || state.step === "received"),
      );
      const title = "text" in item ? item.text : item.file;
      await page.until(title, (wanted) => document.body.textContent.includes(wanted), title);
      if (index === 0) {
        await page.press(`${text("item.more")}: ${title}`);
        await page.press(text("item.pin"));
        await page.until(
          "pinned",
          (w) => document.body.textContent.includes(w),
          text("timeline.pinned"),
        );
      }
    }
    // The pointer of this computer may rest on a row, which would then look chosen.
    await page.run(() => {
      const style = document.createElement("style");
      style.textContent = "*{pointer-events:none!important;caret-color:transparent!important}";
      document.head.append(style);
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    await page.run(() => new Promise((done) => setTimeout(() => done(true), 600)));
    const save = async (screen: string) => {
      const path = join(output, `cap-${platform}-${screen}-${locale}.png`);
      writeFileSync(path, await page.picture());
      console.log(path);
    };
    await save("timeline");
    // The code belongs to the relay of this script, which is gone when anyone sees the picture.
    await page.press(text("devices.open", { count: 3 }));
    await page.press(text("add.open"));
    await page.until(
      "the code",
      (label) => document.querySelector(`[aria-label="${label}"]`) !== null,
      text("add.qr"),
    );
    await page.run(() => new Promise((done) => setTimeout(() => done(true), 600)));
    await save("pair");
  } finally {
    for (const close of closers.toReversed()) await close();
  }
}

const [platform, locale, output] = process.argv.slice(2);
if (
  (platform !== "windows" && platform !== "android") ||
  (locale !== "ko" && locale !== "en") ||
  !output
) {
  throw new Error("say what, in which language and where to: windows ko <folder>");
}
const folder = mkdtempSync(join(tmpdir(), "sharely-capture-"));
mkdirSync(resolve(output), { recursive: true });
try {
  await run(platform, locale, resolve(output), folder);
} finally {
  // Not rmSync: on Windows it fails for names with Korean letters.
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
process.exit();
