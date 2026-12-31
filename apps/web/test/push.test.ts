import { createObservable } from "@sharely/client";
import { ok } from "@sharely/core";
import type { AppPhase } from "@sharely/features";
import { toBase64Url } from "@sharely/protocol";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { followPush } from "../src/push.ts";

const key = new Uint8Array(65).fill(4);
const KEY = toBase64Url(key);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("navigator", { serviceWorker: { ready: Promise.resolve() } });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function createSubscription(applicationServerKey = key) {
  return {
    endpoint: "https://web.push.apple.com/abc",
    options: { applicationServerKey: applicationServerKey.buffer },
    getKey: (name: string) => new Uint8Array(name === "auth" ? 16 : 65).fill(4).buffer,
    unsubscribe: vi.fn(async () => true),
  };
}

function createWorld() {
  let saved: ReturnType<typeof createSubscription> | null = null;
  const subscribe = vi.fn(async (): Promise<unknown> => {
    saved = createSubscription();
    return saved;
  });
  const pushManager = { getSubscription: async () => saved, subscribe };
  const permission = createObservable<string>("not-asked");
  const status = createObservable<{ step: string }>({ step: "online" });
  const phase = createObservable({
    step: "home",
    space: { id: "space", permission, status },
  } as unknown as AppPhase);
  const setPushAddress = vi.fn(async () => true);
  const body = new TextEncoder().encode(JSON.stringify({ publicKey: KEY }));
  const push = followPush({
    app: { phase, setPushAddress },
    transport: { request: async () => ok({ status: 200, body }) },
    registration: Promise.resolve({ pushManager } as unknown as ServiceWorkerRegistration),
  });
  return {
    ...{ push, permission, status, phase, setPushAddress, subscribe },
    has: (subscription: typeof saved) => {
      saved = subscription;
    },
    settle: () => vi.advanceTimersByTimeAsync(0),
  };
}

test("asks Apple only once the person allowed it, and tells the relay once", async () => {
  const world = createWorld();
  await world.settle();
  expect(world.push.state.get()).toBe("off");
  expect(world.subscribe).not.toHaveBeenCalled();
  world.permission.set("granted");
  expect(world.push.state.get()).toBe("connecting");
  await world.settle();
  expect(world.push.state.get()).toBe("on");
  expect(world.subscribe).toHaveBeenCalledWith({
    userVisibleOnly: true,
    applicationServerKey: KEY,
  });
  world.status.set({ step: "offline" });
  world.status.set({ step: "online" });
  await world.settle();
  expect(world.setPushAddress).toHaveBeenCalledTimes(1);
});

test("says that it failed when Apple never answers, and tries again when asked", async () => {
  const world = createWorld();
  world.subscribe.mockReturnValueOnce(new Promise(() => undefined));
  world.permission.set("granted");
  await vi.advanceTimersByTimeAsync(20_000);
  expect(world.push.state.get()).toBe("failed");
  world.push.retry();
  await world.settle();
  expect(world.push.state.get()).toBe("on");
});

test("replaces an address for another key of the relay", async () => {
  const world = createWorld();
  const old = createSubscription(new Uint8Array(65).fill(9));
  world.has(old);
  world.permission.set("granted");
  await world.settle();
  expect(old.unsubscribe).toHaveBeenCalled();
  expect(world.subscribe).toHaveBeenCalled();
  expect(world.push.state.get()).toBe("on");
});

test("gives the address up when the device leaves the space", async () => {
  const world = createWorld();
  world.permission.set("granted");
  await world.settle();
  const subscription = createSubscription();
  world.has(subscription);
  world.phase.set({ step: "start" } as AppPhase);
  await world.settle();
  expect(subscription.unsubscribe).toHaveBeenCalled();
  expect(world.push.state.get()).toBe("off");
});
