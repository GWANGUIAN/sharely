import { expect, test } from "vitest";
import { startHandover } from "../src/handover.ts";
import { createFakeNative, settle } from "./fake-native.ts";

async function start({ hasSpace = true } = {}) {
  const steps: string[] = [];
  const fake = createFakeNative(({ do: name }) => {
    steps.push(String(name));
    return { ok: null };
  });
  const handover = await startHandover(fake.native, new EventTarget(), () => {
    steps.push("back");
  });
  handover.follow({
    async handOver() {
      steps.push("save");
      return hasSpace;
    },
    async takeBack() {
      steps.push("read");
    },
  });
  handover.lifecycle.subscribe((event) => steps.push(event));
  steps.length = 0;
  const tell = (type: string) => fake.tell({ type });
  return { handover, steps, tell };
}

test("the page saves before the native part gets the database, and reads it afterwards", async () => {
  const { steps, tell } = await start();
  tell("hand-over");
  await settle();
  expect(steps).toEqual(["paused", "save", "release"]);
  steps.length = 0;
  tell("take-back");
  await settle();
  expect(steps).toEqual(["resumed", "acquire", "read", "back"]);
});

test("the native part is told each time it asks", async () => {
  const { steps, tell } = await start();
  tell("hand-over");
  await settle();
  steps.length = 0;
  tell("hand-over");
  await settle();
  expect(steps).toEqual(["paused", "release"]);
});

test("a quick change of apps changes nothing", async () => {
  const { steps, tell, handover } = await start();
  tell("hand-over");
  tell("take-back");
  await handover.whenOwner();
  await settle();
  expect(steps).toEqual(["paused", "resumed"]);
});

test("without a space the page keeps the database", async () => {
  const { steps, tell } = await start({ hasSpace: false });
  tell("hand-over");
  await settle();
  tell("take-back");
  await settle();
  expect(steps).toEqual(["paused", "save", "resumed"]);
});

test("what needs the database waits until the page is back", async () => {
  const { steps, tell, handover } = await start();
  tell("hand-over");
  const waiting = handover.whenOwner().then(() => steps.push("may write"));
  await settle();
  expect(steps).not.toContain("may write");
  tell("take-back");
  await waiting;
  expect(steps.slice(-3)).toEqual(["read", "back", "may write"]);
});

test("a push wakes the connection of the page", async () => {
  const { steps, tell } = await start();
  tell("wake");
  expect(steps).toEqual(["online"]);
});
