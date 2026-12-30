import { translator } from "@sharely/i18n";
import { createFakeFile } from "@sharely/platform";
import { FAKE_REGISTRATION_KEY } from "@sharely/testing";
import { expect, test } from "vitest";
import { nameOfSender } from "../src/timeline/entry.ts";
import { createPair, createWorld, type TestDevice } from "./world.ts";

const english = translator("en");
const lastNotice = ({ notices }: TestDevice) => notices.at(-1)?.say(english);
const bigFile = (name = "video.mp4") => createFakeFile(name, "", new Uint8Array(30_000_000));

test("text arrives, and both sides say so", async () => {
  const { world, pc, mac } = await createPair();
  expect(await pc.space.sending.send("hello", "all")).toBe(true);
  await world.until(() => mac.entries.length === 1);
  const [received] = mac.entries;
  expect(received).toMatchObject({ kind: "text", body: "hello", delivery: { state: "received" } });
  expect(received && nameOfSender(english, received.sender)).toBe("PC");
  await world.until(() => {
    const { delivery } = pc.entry("hello");
    return delivery.state === "sent" && delivery.isEverywhere;
  });
});

test("a device that is off is named until it has the item", async () => {
  const { world, pc, mac } = await createPair();
  mac.network.offline();
  await world.until(() => pc.space.devices.get().some(({ isOnline }) => !isOnline));
  await pc.space.sending.send("later", "all");
  await world.until(() => pc.entry("later").delivery.state === "sent");
  expect(pc.entry("later").delivery).toMatchObject({ pending: ["MacBook"], isEverywhere: false });
  mac.network.online();
  await world.until(() => {
    const { delivery } = pc.entry("later");
    return delivery.state === "sent" && delivery.isEverywhere;
  });
});

test("without a connection items wait, and the status says so once", async () => {
  const { world, pc, mac } = await createPair();
  const steps: string[] = [];
  pc.space.status.subscribe(() => steps.push(pc.space.status.get().step));
  pc.network.offline();
  await pc.space.sending.send("waiting", "all");
  expect(pc.entry("waiting").delivery).toEqual({ state: "waiting" });
  await world.clock.advance(60_000);
  pc.network.online();
  pc.space.checkConnection();
  await world.until(() => mac.entries.length === 1);
  expect(steps).toEqual(["connecting", "offline", "online"]);
});

test("rows that look the same stay the same object", async () => {
  const { world, pc } = await createPair();
  await pc.space.sending.send("one", "all");
  await world.until(() => pc.entry("one").delivery.state === "sent");
  await world.clock.advance(5_000);
  const before = pc.entry("one");
  await pc.space.sending.send("two", "all");
  void pc.space.rename("Office PC");
  await world.clock.advance(5_000);
  expect(pc.entry("one")).toBe(before);
});

test("links get their title on the device that sends them", async () => {
  const { world, pc, mac } = await createPair();
  const url = "https://example.com/meeting";
  void pc.space.sending.send(` ${url} `, "all");
  await world.until(() => mac.entries.length === 1);
  expect(mac.entries[0]).toMatchObject({ kind: "link", body: url, title: "Team meeting" });

  await pc.app.changePreferences({ linkTitles: false });
  void pc.space.sending.send(url, "all");
  await world.until(() => mac.entries.length === 2);
  expect(mac.entries[0]).toMatchObject({ kind: "link", title: null });
});

test("a page that does not answer holds a link up only for a moment", async () => {
  const { world, pc, mac } = await createPair();
  Object.assign(pc.ports.linkTitles ?? {}, { titleOf: () => new Promise(() => undefined) });
  const start = world.clock.now();
  void pc.space.sending.send("https://example.com/slow", "all");
  await world.until(() => mac.entries.length === 1);
  expect(world.clock.now() - start).toBeLessThan(2_000);
});

test("an item is deleted when it cannot be undone any more", async () => {
  const { world, pc, mac } = await createPair();
  await pc.space.sending.send("oops", "all");
  await world.until(() => mac.entries.length === 1);
  pc.space.removing.remove(pc.entry("oops"));
  expect(pc.entries).toHaveLength(0);
  pc.notices.at(-1)?.action?.run();
  await world.until(() => pc.entries.length === 1);
  pc.notices.at(-1)?.onClose?.();
  await world.clock.advance(1_000);
  expect(mac.entries).toHaveLength(1);

  pc.space.removing.remove(pc.entry("oops"));
  pc.notices.at(-1)?.onClose?.();
  await world.until(() => mac.entries.length === 0);
  expect(pc.entries).toHaveLength(0);
  pc.notices.at(-1)?.action?.run();
  expect(lastNotice(pc)).toBe(english("item.deletedAlready"));
});

test("leaving the app deletes at once what waits for undo", async () => {
  const { world, pc, mac } = await createPair();
  await pc.space.sending.send("oops", "all");
  await world.until(() => mac.entries.length === 1);
  pc.space.removing.remove(pc.entry("oops"));
  pc.lifecycle.emit("paused");
  await world.until(() => mac.entries.length === 0);
});

test("a large file waits for the person, and shows how far it is", async () => {
  const { world, pc, mac } = await createPair({ files: [bigFile()] });
  await pc.space.sending.pickFiles("all");
  await world.until(() => mac.entries[0]?.delivery.state === "offered");
  expect(mac.entry("video.mp4").isAvailable).toBe(false);
  const percents: (number | null)[] = [];
  mac.space.entries.subscribe(() => {
    const delivery = mac.entries[0]?.delivery;
    if (delivery?.state === "moving") percents.push(delivery.percent);
  });
  void mac.space.download(mac.entry("video.mp4").id);
  await world.until(() => mac.entries[0]?.delivery.state === "received");
  const known = percents.filter((percent) => percent !== null);
  expect(known.length).toBeGreaterThan(1);
  expect(known).toEqual([...known].sort((a, b) => a - b));
  await mac.space.use(mac.entry("video.mp4"));
  expect(mac.opener.opened).toHaveLength(1);
});

test("a cancelled file does not go on, and comes back with undo", async () => {
  const { world, pc, mac } = await createPair({ files: [bigFile()] });
  void pc.space.sending.pickFiles("all");
  await world.until(() => pc.entries[0]?.delivery.state === "moving");
  pc.space.removing.remove(pc.entry("video.mp4"));
  expect(lastNotice(pc)).toBe(english("item.sendingCancelled"));
  await world.clock.advance(9_000);
  expect(mac.entries).toHaveLength(0);
  pc.notices.at(-1)?.action?.run();
  await world.until(() => mac.entries.length === 1);
});

test("a file that is gone can be replaced, and one that is too large is refused", async () => {
  const lost = bigFile("lost.bin");
  const { world, pc, mac } = await createPair({ files: [lost] });
  pc.network.offline();
  await pc.space.sending.pickFiles("all");
  Object.assign(lost, { read: async () => ({ ok: false, error: "missing" }) });
  pc.network.online();
  await world.until(() => pc.entry("lost.bin").delivery.state === "failed");
  expect(pc.entry("lost.bin").delivery).toMatchObject({ next: "choose-file" });
  Object.assign(lost, { read: bigFile().read });
  await pc.space.sending.chooseFile(pc.entry("lost.bin").id);
  await world.until(() => mac.entries.length === 1);

  const huge = { ...bigFile("huge.iso"), size: 600_000_000 };
  await pc.space.sending.sendFiles([huge], "all");
  expect(lastNotice(pc)).toBe(english("item.failedTooLarge"));
});

test("copying writes the whole of a long text", async () => {
  const { world, pc, mac } = await createPair();
  const long = "가나다라 ".repeat(40_000);
  await pc.space.sending.send(long, "all");
  await world.until(() => mac.entries[0]?.delivery.state === "received");
  const [entry] = mac.entries;
  if (entry) await mac.space.use(entry);
  expect(mac.clipboard.text).toBe(long);
  expect(mac.space.copiedId.get()).toBe(entry?.id);
  mac.clipboard.fail("denied");
  if (entry) await mac.space.use(entry);
  expect(lastNotice(mac)).toBe(english("item.notCopied"));
});

test("the clipboard button respects marks, and can send once", async () => {
  const { world, pc, mac } = await createPair();
  await pc.space.sending.sendClipboard("all");
  expect(lastNotice(pc)).toBe(english("compose.clipboardEmpty"));
  pc.clipboard.copy("secret", { isProtected: true });
  await pc.space.sending.sendClipboard("all");
  expect(lastNotice(pc)).toBe(english("hud.protected"));
  expect(pc.entries).toHaveLength(0);
  pc.notices.at(-1)?.action?.run();
  await world.until(() => mac.entries.length === 1);
});

test("what another app shares before the device is connected is sent once it is", async () => {
  const world = createWorld();
  const pc = await world.device("PC").open();
  pc.shareIntake.share({ kind: "text", text: "early" });
  void pc.start.enter({ kind: "key", key: FAKE_REGISTRATION_KEY });
  await pc.online();
  await world.until(() => pc.entries.length === 1);
  pc.shareIntake.share({ kind: "files", files: [createFakeFile("a.txt", "", new Uint8Array(3))] });
  await world.until(() => pc.entries.length === 2);
});

test("a full storage shows, and a failed setting goes back", async () => {
  const world = createWorld();
  const pc = await world.device("PC").create();
  pc.database.failWrites("full");
  await pc.space.sending.send("does not fit", "all");
  expect(lastNotice(pc)).toBe(english("send.storageFull"));
  pc.preferences.failWrites("full");
  await pc.app.changePreferences({ autoCopy: true });
  expect(pc.app.preferences.get().autoCopy).toBe(false);
  expect(lastNotice(pc)).toBe(english("settings.notSaved"));
  await pc.space.changeSettings({ keepMs: null });
  expect(pc.space.settings.get().keepMs).not.toBeNull();
});
