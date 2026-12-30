import { createObservable, createSpace, joinSpace, openClient } from "@sharely/client";
import type { DeviceKind } from "@sharely/core";
import { type AppCore, openApp } from "@sharely/features";
import type { Locale } from "@sharely/i18n";
import { createWebTransport } from "@sharely/platform";
import { FAKE_REGISTRATION_KEY, FakeRelay } from "@sharely/testing";
import { createDemoClock, until } from "./demo-clock.ts";
import { createDemoDevice, type DemoDevice, type Pace, WATCHABLE } from "./demo-device.ts";
import { demoClipboard, fillScene, type Scene } from "./scenes.ts";

export interface DemoWorldOptions {
  locale: Locale;
  scene: Scene;
  /** These are in the space from the start. The first one makes it. */
  members: readonly DeviceKind[];
  /** Of a real relay on this computer. Leave out for the one in memory. */
  relayPort?: number | undefined;
}

export interface RunningDevice extends DemoDevice {
  app: AppCore;
}

export type DemoWorld = Awaited<ReturnType<typeof createDemoWorld>>;

/** The relay and every device of a story. The devices run the real client. */
export async function createDemoWorld({ locale, scene, members, relayPort }: DemoWorldOptions) {
  const clock = createDemoClock();
  const pace: Pace = { bytesPerMs: Number.POSITIVE_INFINITY };
  const address = relayPort
    ? { transport: createWebTransport(`http://localhost:${relayPort}`), audience: "relay.test" }
    : fakeAddress(clock);
  const devices = new Map<DeviceKind, DemoDevice>();
  const running = new Map<DeviceKind, Promise<RunningDevice>>();
  const deviceOf = (kind: DeviceKind) => {
    const known = devices.get(kind);
    if (known) return known;
    const created = createDemoDevice({ kind, locale, clock, relay: address, pace });
    devices.set(kind, created);
    return created;
  };
  /** Turns a device on, once. */
  const start = (kind: DeviceKind) => {
    const known = running.get(kind);
    if (known) return known;
    const device = deviceOf(kind);
    const started = openApp(device.ports).then((app) => ({ ...device, app }));
    running.set(kind, started);
    return started;
  };

  await connect(members.map(deviceOf));
  for (const kind of ["android", "iphone"] as const) {
    deviceOf(kind).clipboard.copy(demoClipboard(locale));
  }
  await fillScene({ scene, locale, clock, pace, deviceOf });
  pace.bytesPerMs = WATCHABLE;
  for (const kind of members) {
    const { app, notifications } = await start(kind);
    if (scene !== "first") {
      await notifications.requestPermission();
      await app.changePreferences({ hasPracticed: true });
    }
    await until(app.phase, ({ step }) => step === "home");
    const phase = app.phase.get();
    if (phase.step === "home") await until(phase.space.status, ({ step }) => step === "online");
  }
  const isOffline = createObservable(false);
  return {
    start,
    deviceOf,
    isOffline,
    isLocked: createObservable(false),
    setOffline(offline: boolean) {
      isOffline.set(offline);
      for (const { network, lifecycle } of devices.values()) {
        if (offline) network.offline();
        else network.online();
        lifecycle.emit(offline ? "offline" : "online");
      }
    },
    /** The space that a device is in. */
    async spaceOf(kind: DeviceKind) {
      const { app } = await start(kind);
      const phase = app.phase.get();
      if (phase.step !== "home") throw new Error(`${kind} is not connected`);
      return phase.space;
    },
    /** What the camera sees when the person points it at the other device. */
    async codeInView() {
      for (const device of running.values()) {
        const phase = (await device).app.phase.get();
        const state = phase.step === "home" ? phase.space.inviting.state.get() : null;
        if (state?.step === "showing") return state;
      }
      return null;
    },
    async close() {
      for (const device of running.values()) (await device).app.close();
    },
  };
}

function fakeAddress(clock: ReturnType<typeof createDemoClock>) {
  const transport = new FakeRelay({ clock });
  return { transport, audience: transport.audience };
}

/** Without the screens, which the stories about connecting show. */
async function connect([first, ...others]: readonly DemoDevice[]) {
  if (!first) return;
  const created = await createSpace(first.ports.client, {
    registrationKey: FAKE_REGISTRATION_KEY,
    device: first.ports.device,
  });
  if (!created.ok) throw new Error(`No space: ${created.error}`);
  if (others.length === 0) return;
  const opened = await openClient(first.ports.client);
  if (!opened.ok) throw new Error(`No client: ${opened.error}`);
  const client = opened.value;
  client.start();
  await until(client.connection, ({ step }) => step === "ready");
  for (const { ports } of others) {
    const invitation = client.invite();
    await until(invitation.state, ({ step }) => step === "showing");
    const state = invitation.state.get();
    if (state.step !== "showing") throw new Error("No code");
    const joining = joinSpace(ports.client, { from: state.link, device: ports.device });
    await until(joining.state, ({ step }) => step === "joined");
    await until(invitation.state, ({ step }) => step === "added");
  }
  client.close();
}
