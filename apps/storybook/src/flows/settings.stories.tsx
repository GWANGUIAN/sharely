import { type Translate, translator } from "@sharely/i18n";
import { expect, screen, waitFor } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { localeOf } from "./demo-text.ts";
import { DeviceApp } from "./device-app.tsx";
import { demoWorld } from "./use-demo-world.ts";

const meta = preview.meta({
  title: "Flows/Settings",
  component: DeviceApp,
  args: { kind: "windows", scene: "few", locale: "ko" },
  parameters: { controls: { disable: true }, hasOwnToasts: true },
  render: (args, { globals }) => <DeviceApp {...args} locale={localeOf(globals)} />,
});

const windows = async () => (await (await demoWorld()).start("windows")).app;
const gear = (text: Translate) => screen.findByRole("button", { name: text("settings.title") });

export const ChangesShortcuts = meta.story({
  play: async ({ globals, step, userEvent }) => {
    const text = translator(localeOf(globals));
    const { preferences } = await windows();
    const copy = () => preferences.get().shortcuts.copy;
    await userEvent.click(await gear(text));
    await step("keeps the old shortcut when another app has the new one", async () => {
      await userEvent.click(await screen.findByRole("radio", { name: "Ctrl+Alt" }));
      await expect(
        await screen.findByText(text("shortcut.taken", { keys: "Ctrl+Alt+C" })),
      ).toBeVisible();
      await expect(copy().modifiers).toEqual(["Ctrl", "Shift"]);
    });
    await step("changes both with one choice", async () => {
      await userEvent.click(screen.getByRole("radio", { name: "Alt" }));
      await waitFor(() => expect(copy().modifiers).toEqual(["Alt"]));
    });
    await step("records pressed keys and refuses basic ones", async () => {
      await userEvent.click(screen.getByRole("radio", { name: text("shortcut.custom") }));
      await userEvent.click(
        screen.getByRole("button", { name: new RegExp(`^${text("shortcut.copy")}`) }),
      );
      await userEvent.keyboard("{Control>}c{/Control}");
      await expect(screen.getByText(text("shortcut.reserved", { keys: "Ctrl+C" }))).toBeVisible();
      await userEvent.keyboard("{Control>}{Shift>}9{/Shift}{/Control}");
      await waitFor(() => expect(copy().key).toBe("9"));
    });
  },
});

export const RemovesDevice = meta.story({
  play: async ({ globals, userEvent }) => {
    const text = translator(localeOf(globals));
    const { devices } = await (await demoWorld()).spaceOf("windows");
    await userEvent.click(
      await screen.findByRole("button", { name: text("devices.open", { count: 3 }) }),
    );
    await userEvent.click(
      await screen.findByRole("button", {
        name: text("devices.remove", { device: "MacBook Air" }),
      }),
    );
    await expect(screen.getByText(text("devices.removeBody"))).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: text("devices.removeAction") }));
    await waitFor(() => expect(devices.get()).toHaveLength(2));
  },
});

export const RecoveryCode = meta.story({
  play: async ({ globals, step, userEvent }) => {
    const text = translator(localeOf(globals));
    const { recovery } = await (await demoWorld()).spaceOf("windows");
    const button = (name: string) => screen.findByRole("button", { name });
    await userEvent.click(await gear(text));
    await step("shows a new code until the person has saved it", async () => {
      await expect(await screen.findByText(text("recovery.off"))).toBeVisible();
      await userEvent.click(await button(text("recovery.create")));
      const shown = await screen.findByRole("status", { name: text("recovery.title") });
      await expect(shown).toHaveTextContent(recovery.code.get() ?? "no code");
      await userEvent.click(await button(text("recovery.copy")));
      const copied = await screen.findByText(text("recovery.copied"));
      await waitFor(() => expect(copied).toBeVisible());
      await userEvent.click(await button(text("recovery.done")));
      await expect(await screen.findByText(text("recovery.on"))).toBeVisible();
      await expect(shown).not.toBeInTheDocument();
    });
    await step("removes it", async () => {
      await userEvent.click(await button(text("recovery.remove")));
      await expect(await screen.findByText(text("recovery.off"))).toBeVisible();
    });
  },
});

export const PhoneSettings = meta.story({
  args: { kind: "android" },
  play: async ({ globals, step, userEvent }) => {
    const locale = localeOf(globals);
    const text = translator(locale);
    const { settings } = await (await demoWorld()).spaceOf("android");
    await userEvent.click(await gear(text));
    await step("leaves out what a phone cannot do", async () => {
      await expect(await screen.findByText(text("settings.autoCopy"))).toBeVisible();
      await expect(screen.queryByText(text("shortcut.title"))).toBeNull();
      await expect(screen.queryByText(text("settings.autoShare"))).toBeNull();
    });
    await step("changes how long items stay", async () => {
      await userEvent.click(screen.getByRole("combobox", { name: text("settings.keep") }));
      await userEvent.click(
        await screen.findByRole("option", { name: text("settings.keepForever") }),
      );
      await waitFor(() => expect(settings.get().keepMs).toBeNull());
    });
    await step("switches the language", async () => {
      await userEvent.click(
        await screen.findByRole("combobox", { name: text("settings.language") }),
      );
      const other = locale === "ko" ? "en" : "ko";
      await userEvent.click(
        await screen.findByRole("option", { name: other === "en" ? "English" : "한국어" }),
      );
      await expect(await screen.findByText(translator(other)("settings.keep"))).toBeVisible();
    });
  },
});

export const PracticesShortcut = meta.story({
  play: async ({ globals, userEvent }) => {
    const text = translator(localeOf(globals));
    await (await windows()).changePreferences({ hasPracticed: false });
    const { entries } = await (await demoWorld()).spaceOf("windows");
    const title = await screen.findByText(text("practice.title"));
    await userEvent.keyboard("{Control>}c{/Control}");
    await expect(title).toBeVisible();
    await userEvent.keyboard("{Control>}{Shift>}c{/Shift}{/Control}");
    await waitFor(() => expect(title).not.toBeInTheDocument());
    await waitFor(() => expect(entries.get()[0]?.body).toBe(text("practice.sentence")));
  },
});
