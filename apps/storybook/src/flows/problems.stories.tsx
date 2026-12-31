import { err, ok } from "@sharely/core";
import { type AppCore, type AppPorts, openApp, SharelyApp } from "@sharely/features";
import { type Locale, translator } from "@sharely/i18n";
import type { UpdaterPort } from "@sharely/platform";
import { FakeRelay } from "@sharely/testing";
import { useEffect, useState } from "react";
import { expect, screen, waitFor } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { createDemoClock } from "./demo-clock.ts";
import { createDemoDevice } from "./demo-device.ts";
import { localeOf } from "./demo-text.ts";
import { DeviceApp } from "./device-app.tsx";
import { demoWorld } from "./use-demo-world.ts";

type ReadKey = AppPorts["client"]["secureStore"]["get"];

interface OneDeviceProps {
  locale: Locale;
  /** What this device has instead of the usual parts. Must stay the same object. */
  ports: Partial<AppPorts>;
}

/** One device that has not been connected yet. */
function OneDevice({ locale, ports: own }: OneDeviceProps) {
  const [app, setApp] = useState<AppCore | null>(null);
  useEffect(() => {
    const clock = createDemoClock();
    const transport = new FakeRelay({ clock });
    const relay = { transport, audience: transport.audience };
    const pace = { bytesPerMs: 1 };
    const { ports } = createDemoDevice({ kind: "windows", locale, clock, relay, pace });
    let opened: AppCore | null = null;
    void openApp({ ...ports, ...own }).then((core) => {
      opened = core;
      setApp(core);
    });
    return () => opened?.close();
  }, [locale, own]);
  return app && <SharelyApp app={app} />;
}

interface StorageProblemProps {
  locale: Locale;
  readKey: ReadKey;
}

/** One device whose storage answers in its own way. */
function StorageProblem({ locale, readKey }: StorageProblemProps) {
  const [app, setApp] = useState<AppCore | null>(null);
  useEffect(() => {
    const clock = createDemoClock();
    const transport = new FakeRelay({ clock });
    const relay = { transport, audience: transport.audience };
    const { ports } = createDemoDevice({
      kind: "windows",
      locale,
      clock,
      relay,
      pace: { bytesPerMs: 1 },
    });
    const secureStore = { ...ports.client.secureStore, get: readKey };
    void openApp({ ...ports, client: { ...ports.client, secureStore } }).then(setApp);
  }, [locale, readKey]);
  return app && <SharelyApp app={app} />;
}

const meta = preview.meta({
  title: "Flows/Problems",
  parameters: { controls: { disable: true }, hasOwnToasts: true },
});

// Outside the stories, so that they stay the same function.
const never: ReadKey = () => new Promise(() => undefined);
const fail: ReadKey = async () => err("unavailable");
const readNonsense: ReadKey = async () => ok({ kind: "bytes", bytes: new Uint8Array([1, 2, 3]) });

export const Loading = meta.story({
  render: (_, { globals }) => <StorageProblem locale={localeOf(globals)} readKey={never} />,
});

export const StorageUnavailable = meta.story({
  render: (_, { globals }) => <StorageProblem locale={localeOf(globals)} readKey={fail} />,
  play: async ({ globals }) => {
    const text = translator(localeOf(globals));
    await expect(await screen.findByText(text("app.unavailableTitle"))).toBeVisible();
  },
});

export const Damaged = meta.story({
  render: (_, { globals }) => <StorageProblem locale={localeOf(globals)} readKey={readNonsense} />,
  play: async ({ globals }) => {
    const text = translator(localeOf(globals));
    await expect(await screen.findByText(text("app.damagedTitle"))).toBeVisible();
  },
});

/** Another device takes this one out of the space. */
export const Removed = meta.story({
  render: (_, { globals }) => <DeviceApp kind="macos" scene="few" locale={localeOf(globals)} />,
  play: async ({ globals, userEvent }) => {
    const text = translator(localeOf(globals));
    const pc = await (await demoWorld()).spaceOf("windows");
    const mac = pc.devices.get().find(({ kind }) => kind === "macos");
    if (!mac) throw new Error("There is no Mac");
    await pc.removeDevice(mac);
    await expect(await screen.findByText(text("home.removedBody"))).toBeVisible();
    await expect(screen.queryByLabelText(text("compose.label"))).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: text("home.connectAgain") }));
    await expect(await screen.findByLabelText(text("start.entryLabel"))).toBeVisible();
  },
});

export const StorageFull = meta.story({
  render: (_, { globals }) => <DeviceApp kind="windows" scene="few" locale={localeOf(globals)} />,
  play: async ({ globals, userEvent }) => {
    const text = translator(localeOf(globals));
    const world = await demoWorld();
    const field = await screen.findByLabelText(text("compose.label"));
    world.deviceOf("windows").database.failWrites("full");
    await userEvent.type(field, "no room{Enter}");
    const toast = await screen.findByText(text("send.storageFull"));
    await waitFor(() => expect(toast).toBeVisible()); // It fades in.
    // The text is not lost.
    await waitFor(() => expect(field).toHaveValue("no room"));
    await (await world.spaceOf("macos")).sending.send("from the Mac", "all");
    await expect(await screen.findByText(text("home.storageFull"))).toBeVisible();
  },
});

const newVersion = (download: UpdaterPort["download"]): UpdaterPort => ({
  way: "restart",
  current: "1.0.0",
  check: async () => ok({ version: "1.0.1" }),
  download,
  install: () => new Promise(() => undefined),
});
const hasNewVersion = { updater: newVersion(async () => ok(undefined)) };
const hasStrangeUpdate = { updater: newVersion(async () => err("invalid-signature")) };

export const NewVersion = meta.story({
  render: (_, { globals }) => <OneDevice locale={localeOf(globals)} ports={hasNewVersion} />,
  play: async ({ globals, userEvent }) => {
    const text = translator(localeOf(globals));
    await expect(
      await screen.findByText(text("update.available", { version: "1.0.1" })),
    ).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: text("update.now") }));
    await expect(await screen.findByText(text("update.installing"))).toBeVisible();
  },
});

export const StrangeUpdate = meta.story({
  render: (_, { globals }) => <OneDevice locale={localeOf(globals)} ports={hasStrangeUpdate} />,
  play: async ({ globals, userEvent }) => {
    const text = translator(localeOf(globals));
    await userEvent.click(await screen.findByRole("button", { name: text("update.now") }));
    await expect(await screen.findByText(text("update.untrusted"))).toBeVisible();
    await expect(screen.getByRole("button", { name: text("update.again") })).toBeVisible();
  },
});
