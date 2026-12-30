import { DEVICE_KINDS } from "@sharely/core";
import { translator } from "@sharely/i18n";
import { FAKE_REGISTRATION_KEY } from "@sharely/testing";
import { expect, screen, waitFor } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { until } from "./demo-clock.ts";
import { demoText, localeOf } from "./demo-text.ts";
import { DeviceApp } from "./device-app.tsx";
import { scenes } from "./scenes.ts";
import { demoWorld } from "./use-demo-world.ts";

const meta = preview.meta({
  title: "Flows/Device",
  component: DeviceApp,
  args: { kind: "windows", locale: "ko" },
  argTypes: {
    kind: { control: "select", options: DEVICE_KINDS },
    locale: { table: { disable: true } },
    firstDevice: { control: "select", options: DEVICE_KINDS },
    scene: { control: "select", options: scenes },
    relayPort: { control: "number" },
  },
  parameters: { hasOwnToasts: true },
  render: (args, { globals }) => <DeviceApp {...args} locale={localeOf(globals)} />,
});

/** The frame that the other flows show. */
export const Device = meta.story({});

/** Shows a code on the first computer, and returns it. */
async function openInvitation() {
  const { inviting } = await (await demoWorld()).spaceOf("windows");
  inviting.open();
  await until(inviting.state, ({ step }) => step === "showing");
  const state = inviting.state.get();
  if (state.step !== "showing") throw new Error("There is no code");
  return { inviting, code: state.code };
}

export const FirstPc = meta.story({
  play: async ({ globals, step, userEvent }) => {
    const text = translator(localeOf(globals));
    const entry = await screen.findByLabelText(text("start.entryLabel"));
    await step("starts in the field and explains a mistake", async () => {
      await expect(entry).toHaveFocus();
      await userEvent.keyboard("12345{Enter}");
      await expect(entry).toHaveAccessibleDescription(text("start.codeLength"));
    });
    await step("says so when a key is not known", async () => {
      await userEvent.clear(entry);
      await userEvent.paste("SHRL-3333-3333-3333-3333");
      await userEvent.keyboard("{Enter}");
      await waitFor(() => expect(entry).toHaveAccessibleDescription(text("start.keyRejected")));
    });
    await step("a pasted key leads straight to the QR code", async () => {
      await userEvent.clear(entry);
      await userEvent.paste(FAKE_REGISTRATION_KEY.toLowerCase());
      await userEvent.keyboard("{Enter}");
      await expect(await screen.findByRole("img", { name: text("add.qr") })).toBeVisible();
    });
  },
});

export const ComesBack = meta.story({
  args: { kind: "macos", firstDevice: "windows" },
  play: async ({ globals, step, userEvent }) => {
    const text = translator(localeOf(globals));
    const lost = await (await demoWorld()).spaceOf("windows");
    await lost.recovery.create();
    const code = lost.recovery.code.get() ?? "";
    const enter = async (typed: string) => {
      const entry = await screen.findByLabelText(text("start.entryLabel"));
      await userEvent.clear(entry);
      await userEvent.type(entry, `${typed}{Enter}`);
    };
    const agree = async () =>
      userEvent.click(await screen.findByRole("button", { name: text("recover.action") }));
    await step("explains an incomplete and an unknown code", async () => {
      await enter(code.slice(0, -2));
      await expect(screen.getByLabelText(text("start.entryLabel"))).toHaveAccessibleDescription(
        text("start.recoveryLength", { count: 2 }),
      );
      await enter("SRCV-2222-2222-2222-2222-2222-2222-2222");
      await agree();
      await expect(await screen.findByText(text("start.recoveryUnknown"))).toBeVisible();
    });
    await step("says what will be lost, and then comes back alone", async () => {
      await enter(code.toLowerCase());
      await expect(await screen.findByText(text("recover.devices"))).toBeVisible();
      await expect(screen.getByText(text("recover.items"))).toBeVisible();
      await agree();
      await expect(await screen.findByRole("img", { name: text("add.qr") })).toBeVisible();
      await until(lost.status, (status) => status.step === "stopped");
    });
  },
});

export const PhoneScans = meta.story({
  args: { kind: "android", firstDevice: "windows" },
  play: async ({ globals, userEvent }) => {
    const locale = localeOf(globals);
    const text = translator(locale);
    await openInvitation();
    await userEvent.click(await screen.findByRole("button", { name: text("start.scan") }));
    await userEvent.click(await screen.findByRole("button", { name: demoText(locale).scan }));
    await expect(await screen.findByText(text("joined.title"))).toBeVisible();
  },
});

export const NoCamera = meta.story({
  args: { kind: "iphone", firstDevice: "windows" },
  play: async ({ globals, userEvent }) => {
    const locale = localeOf(globals);
    const text = translator(locale);
    (await demoWorld()).deviceOf("iphone").camera.deny(true);
    await userEvent.click(await screen.findByRole("button", { name: demoText(locale).install }));
    await userEvent.click(await screen.findByRole("button", { name: text("start.scan") }));
    await userEvent.click(await screen.findByRole("button", { name: text("scan.useCode") }));
    await expect(screen.getByLabelText(text("start.entryLabel"))).toHaveFocus();
  },
});

export const PcEntersCode = meta.story({
  args: { kind: "macos", firstDevice: "windows" },
  play: async ({ globals, step, userEvent }) => {
    const text = translator(localeOf(globals));
    const enter = async (code: string) => {
      await userEvent.type(
        await screen.findByLabelText(text("start.entryLabel")),
        `${code.slice(0, 3)} ${code.slice(3)}{Enter}`,
      );
      await expect(await screen.findByText(text("pictures.showTitle"))).toBeVisible();
    };
    await step("stops when the other device sees different pictures", async () => {
      const { inviting, code } = await openInvitation();
      await enter(code);
      await until(inviting.state, (state) => state.step === "comparing");
      inviting.choose(null);
      await expect(await screen.findByLabelText(text("start.entryLabel"))).toBeVisible();
      inviting.close();
    });
    await step("connects with a new code and the right pictures", async () => {
      const { inviting, code } = await openInvitation();
      await enter(code);
      await until(inviting.state, (state) => state.step === "comparing");
      const mac = await (await demoWorld()).start("macos");
      const phase = mac.app.phase.get();
      const shown = phase.step === "start" ? phase.start.state.get() : null;
      if (shown?.step !== "pictures") throw new Error("The new device shows no pictures");
      inviting.choose(shown.pictures);
      await userEvent.click(await screen.findByRole("button", { name: text("pictures.yes") }));
      await expect(await screen.findByText(text("joined.title"))).toBeVisible();
    });
  },
});

export const PicksPictures = meta.story({
  args: { kind: "windows", firstDevice: "windows" },
  play: async ({ globals, step, userEvent }) => {
    const text = translator(localeOf(globals));
    const world = await demoWorld();
    const { inviting } = await world.spaceOf("windows");
    await until(inviting.state, (state) => state.step === "showing");
    const state = inviting.state.get();
    if (state.step !== "showing") throw new Error("There is no code");
    const { app } = await world.start("macos");
    await until(app.phase, (phase) => phase.step === "start");
    const phase = app.phase.get();
    if (phase.step !== "start") throw new Error("The new device is connected already");
    void phase.start.enter({ kind: "code", code: state.code });
    await step("asks for the pictures of the new device", async () => {
      await expect(
        await screen.findByRole("button", { name: text("pictures.none") }),
      ).toBeVisible();
    });
    await step("ends without a connection when none is right", async () => {
      await userEvent.click(screen.getByRole("button", { name: text("pictures.none") }));
      await expect(await screen.findByText(text("add.mismatchTitle"))).toBeVisible();
      await userEvent.click(screen.getByRole("button", { name: text("add.newCode") }));
      await expect(await screen.findByRole("img", { name: text("add.qr") })).toBeVisible();
    });
  },
});
