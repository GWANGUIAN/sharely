import type { LifecycleEvent } from "@sharely/platform";
import { expect, test } from "vitest";
import { followForeground } from "../src/foreground.ts";

function createPage() {
  const page = Object.assign(new EventTarget(), { visibilityState: "visible" as const });
  const network = new EventTarget();
  const foreground = followForeground(page, network);
  const events: LifecycleEvent[] = [];
  const calls: string[] = [];
  foreground.lifecycle.subscribe((event) => events.push(event));
  let hasSpace = true;
  const app = {
    handOver: async () => {
      calls.push("rest");
      return hasSpace;
    },
    takeBack: async () => {
      calls.push("back");
    },
  };
  return {
    ...{ foreground, network, events, calls, app },
    leaveSpace: () => {
      hasSpace = false;
    },
    turn(visibilityState: "visible" | "hidden") {
      Object.assign(page, { visibilityState });
      page.dispatchEvent(new Event("visibilitychange"));
    },
  };
}

/** After everything that is ready to run. */
const soon = () => new Promise((resolve) => setTimeout(resolve));

test("rests in the background, and works again before anyone goes on", async () => {
  const { foreground, turn, events, calls, app } = createPage();
  foreground.follow(app);
  await foreground.whenReady();
  turn("hidden");
  let isReady = false;
  const ready = foreground.whenReady().then(() => {
    isReady = true;
  });
  await soon();
  expect(isReady).toBe(false);
  turn("visible");
  await ready;
  expect(calls).toEqual(["rest", "back"]);
  expect(events).toEqual(["paused", "resumed"]);
});

test("does nothing twice when the person only looked away for a moment", async () => {
  const { foreground, turn, calls, app } = createPage();
  foreground.follow(app);
  for (const state of ["hidden", "visible", "hidden", "visible"] as const) turn(state);
  await foreground.whenReady();
  expect(calls).toEqual([]);
});

test("rests as soon as there is an app, and takes nothing back that was not given", async () => {
  const { foreground, turn, calls, app, leaveSpace } = createPage();
  turn("hidden");
  leaveSpace();
  foreground.follow(app);
  turn("visible");
  turn("hidden");
  await soon();
  turn("visible");
  await foreground.whenReady();
  expect(calls).toContain("rest");
  expect(calls).not.toContain("back");
});

test("tells about the network", () => {
  const { network, events } = createPage();
  network.dispatchEvent(new Event("offline"));
  network.dispatchEvent(new Event("online"));
  expect(events).toEqual(["offline", "online"]);
});
