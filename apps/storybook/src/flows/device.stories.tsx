import { translate } from "@sharely/i18n";
import { expect, screen, waitFor } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { demoText, localeOf } from "./demo-text.ts";
import { DeviceApp } from "./device-app.tsx";
import { scenes } from "./scenes.ts";
import { DEMO_KEY, type DeviceKind, picturesOf } from "./world.ts";

const kinds: DeviceKind[] = ["windows", "mac", "galaxy", "iphone"];

const meta = preview.meta({
  title: "Flows/Device",
  component: DeviceApp,
  args: { kind: "windows", locale: "ko" },
  argTypes: {
    kind: { control: "select", options: kinds },
    locale: { table: { disable: true } },
    firstDevice: { control: "select", options: kinds },
    scene: { control: "select", options: scenes },
  },
  render: (args, { globals }) => <DeviceApp {...args} locale={localeOf(globals)} />,
});

/** The frame that the other flows show. */
export const Device = meta.story({});

export const FirstPc = meta.story({
  play: async ({ globals, step, userEvent }) => {
    const locale = localeOf(globals);
    const entry = screen.getByLabelText(translate(locale, "start.entryLabel"));
    await step("starts in the field and explains a mistake", async () => {
      await expect(entry).toHaveFocus();
      await userEvent.keyboard("12345{Enter}");
      await expect(entry).toHaveAccessibleDescription(translate(locale, "start.codeLength"));
    });
    await step("a pasted key leads straight to the QR code", async () => {
      await userEvent.clear(entry);
      await userEvent.paste(DEMO_KEY.toLowerCase());
      await userEvent.keyboard("{Enter}");
      await expect(
        await screen.findByRole("img", { name: translate(locale, "add.qr") }),
      ).toBeVisible();
    });
  },
});

export const PhoneScans = meta.story({
  args: { kind: "galaxy", firstDevice: "windows" },
  play: async ({ globals, userEvent }) => {
    const locale = localeOf(globals);
    await userEvent.click(screen.getByRole("button", { name: translate(locale, "start.scan") }));
    await userEvent.click(screen.getByRole("button", { name: demoText(locale).scan }));
    await expect(await screen.findByText(translate(locale, "joined.title"))).toBeVisible();
  },
});

export const NoCamera = meta.story({
  args: { kind: "iphone", firstDevice: "windows" },
  play: async ({ globals, userEvent }) => {
    const locale = localeOf(globals);
    window.sharelyWorld?.update({ cameraDenied: true });
    await userEvent.click(screen.getByRole("button", { name: demoText(locale).install }));
    await userEvent.click(screen.getByRole("button", { name: translate(locale, "start.scan") }));
    await userEvent.click(screen.getByRole("button", { name: translate(locale, "scan.useCode") }));
    await expect(screen.getByLabelText(translate(locale, "start.entryLabel"))).toHaveFocus();
  },
});

export const PcEntersCode = meta.story({
  args: { kind: "mac", firstDevice: "windows" },
  play: async ({ globals, step, userEvent }) => {
    const locale = localeOf(globals);
    const world = window.sharelyWorld;
    if (!world) throw new Error("The device did not create its world");
    await step("shows the pictures", async () => {
      await userEvent.keyboard("482 913{Enter}");
      await expect(await screen.findByText(translate(locale, "pictures.showTitle"))).toBeVisible();
    });
    await step("stops when the other device sees different pictures", async () => {
      world.pick(null);
      await expect(await screen.findByText(translate(locale, "start.mismatch"))).toBeVisible();
    });
    await step("connects with a new code and the right pictures", async () => {
      await userEvent.type(
        screen.getByLabelText(translate(locale, "start.entryLabel")),
        "307564{Enter}",
      );
      await screen.findByText(translate(locale, "pictures.showTitle"));
      world.pick(picturesOf(world.get()));
      await waitFor(() =>
        expect(screen.getByText(translate(locale, "joined.title"))).toBeVisible(),
      );
    });
  },
});

export const PicksPictures = meta.story({
  args: { kind: "windows", firstDevice: "windows" },
  play: async ({ globals }) => {
    window.sharelyWorld?.enter("mac", { kind: "code", code: "482913" });
    await expect(
      await screen.findByRole("button", { name: translate(localeOf(globals), "pictures.none") }),
    ).toBeVisible();
  },
});

export const CopiesLatest = meta.story({
  args: { kind: "galaxy", scene: "few" },
  play: async ({ globals, userEvent }) => {
    const newest = window.sharelyWorld?.get().items[0]?.body ?? "";
    await userEvent.click(screen.getByRole("button", { name: newest }));
    await expect(window.sharelyWorld?.get().clipboards.galaxy).toBe(newest);
    await expect(
      screen.getByRole("button", {
        name: `${translate(localeOf(globals), "item.copied")}: ${newest}`,
      }),
    ).toBeVisible();
  },
});

export const SendsToOne = meta.story({
  args: { kind: "windows", scene: "few" },
  play: async ({ globals, step, userEvent }) => {
    const locale = localeOf(globals);
    const receivers = () => Object.keys(window.sharelyWorld?.get().items[0]?.receivers ?? {});
    await step("sends only to the picked device", async () => {
      await userEvent.click(
        screen.getByRole("button", { name: translate(locale, "compose.toAll") }),
      );
      await userEvent.click(await screen.findByRole("checkbox", { name: "MacBook Air" }));
      await userEvent.keyboard("{Escape}");
      await userEvent.type(
        screen.getByLabelText(translate(locale, "compose.label")),
        "only for the phone{Enter}",
      );
      await waitFor(() => expect(receivers()).toEqual(["galaxy"]));
    });
    await step("goes back to every device", async () => {
      await expect(
        screen.getByRole("button", { name: translate(locale, "compose.toAll") }),
      ).toBeVisible();
    });
  },
});

export const SearchesAndUndoes = meta.story({
  args: { kind: "windows", scene: "many" },
  play: async ({ globals, step, userEvent }) => {
    const locale = localeOf(globals);
    await step("finds the oldest of 1,000 items", async () => {
      await userEvent.click(
        screen.getByRole("button", { name: translate(locale, "timeline.search") }),
      );
      await userEvent.keyboard("1000");
      await expect(
        await screen.findByText(translate(locale, "timeline.count", { count: 1 })),
      ).toBeVisible();
    });
    await step("says so when nothing matches, and offers a way back", async () => {
      await userEvent.keyboard("zzz");
      await userEvent.click(
        await screen.findByRole("button", { name: translate(locale, "timeline.clear") }),
      );
      await expect(await screen.findByText(translate(locale, "timeline.today"))).toBeVisible();
    });
    await step("brings a deleted item back", async () => {
      const more = screen.getAllByRole("button", {
        name: new RegExp(`^${translate(locale, "item.more")}`),
      })[0];
      if (!more) throw new Error("No item menu");
      await userEvent.click(more);
      await userEvent.click(
        await screen.findByRole("menuitem", { name: translate(locale, "item.delete") }),
      );
      await expect(window.sharelyWorld?.get().items).toHaveLength(999);
      await userEvent.click(
        await screen.findByRole("button", { name: translate(locale, "item.undo") }),
      );
      await expect(window.sharelyWorld?.get().items).toHaveLength(1000);
    });
  },
});

export const EveryState = meta.story({ args: { kind: "windows", scene: "states" } });
export const NothingYet = meta.story({ args: { kind: "galaxy", scene: "empty" } });

export const FromNotification = meta.story({
  args: { kind: "galaxy", scene: "few" },
  play: async ({ globals, userEvent }) => {
    const locale = localeOf(globals);
    window.sharelyWorld?.update({ locked: true });
    window.sharelyWorld?.send("windows", { body: "from the PC" }, ["galaxy"]);
    await userEvent.click(
      await screen.findByRole("button", {
        name: new RegExp(translate(locale, "notice.tapToCopy")),
      }),
    );
    await expect(
      await screen.findByRole("button", {
        name: `${translate(locale, "item.copied")}: from the PC`,
      }),
    ).toBeVisible();
  },
});

export const ChangesShortcuts = meta.story({
  args: { kind: "windows", scene: "few" },
  play: async ({ globals, step, userEvent }) => {
    const locale = localeOf(globals);
    const copyKeys = () => window.sharelyWorld?.get().shortcuts.copy.modifiers;
    await userEvent.click(
      screen.getByRole("button", { name: translate(locale, "settings.title") }),
    );
    await step("keeps the old shortcut when another app has the new one", async () => {
      await userEvent.click(await screen.findByRole("radio", { name: "Ctrl+Alt" }));
      await expect(
        screen.getByText(translate(locale, "shortcut.taken", { keys: "Ctrl+Alt+C" })),
      ).toBeVisible();
      await expect(copyKeys()).toEqual(["Ctrl", "Shift"]);
    });
    await step("changes both with one choice", async () => {
      await userEvent.click(screen.getByRole("radio", { name: "Alt" }));
      await expect(copyKeys()).toEqual(["Alt"]);
    });
    await step("records pressed keys and refuses basic ones", async () => {
      await userEvent.click(
        screen.getByRole("radio", { name: translate(locale, "shortcut.custom") }),
      );
      await userEvent.click(
        screen.getByRole("button", {
          name: new RegExp(`^${translate(locale, "shortcut.copy")}`),
        }),
      );
      await userEvent.keyboard("{Control>}c{/Control}");
      await expect(
        screen.getByText(translate(locale, "shortcut.reserved", { keys: "Ctrl+C" })),
      ).toBeVisible();
      await userEvent.keyboard("{Control>}{Shift>}9{/Shift}{/Control}");
      await expect(window.sharelyWorld?.get().shortcuts.copy.key).toBe("9");
    });
  },
});

export const RemovesDevice = meta.story({
  args: { kind: "windows", scene: "few" },
  play: async ({ globals, userEvent }) => {
    const locale = localeOf(globals);
    await userEvent.click(
      screen.getByRole("button", { name: translate(locale, "devices.open", { count: 3 }) }),
    );
    await userEvent.click(
      await screen.findByRole("button", {
        name: translate(locale, "devices.remove", { device: "MacBook Air" }),
      }),
    );
    await expect(screen.getByText(translate(locale, "devices.removeBody"))).toBeVisible();
    await userEvent.click(
      screen.getByRole("button", { name: translate(locale, "devices.removeAction") }),
    );
    await expect(window.sharelyWorld?.get().members).toHaveLength(2);
  },
});

export const CreatesRecoveryCode = meta.story({
  args: { kind: "galaxy", scene: "few" },
  play: async ({ globals, step, userEvent }) => {
    const locale = localeOf(globals);
    await userEvent.click(
      screen.getByRole("button", { name: translate(locale, "settings.title") }),
    );
    await userEvent.click(
      await screen.findByRole("button", { name: translate(locale, "recovery.create") }),
    );
    await expect(screen.getByText(translate(locale, "recovery.keep"))).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: translate(locale, "recovery.done") }));
    await step("switches the language", async () => {
      const other = locale === "ko" ? "en" : "ko";
      await userEvent.click(
        screen.getByRole("combobox", { name: translate(locale, "settings.language") }),
      );
      await userEvent.click(
        await screen.findByRole("option", { name: other === "en" ? "English" : "한국어" }),
      );
      await expect(await screen.findByText(translate(other, "recovery.title"))).toBeVisible();
    });
  },
});

export const PracticesShortcut = meta.story({
  args: { kind: "windows", scene: "few" },
  play: async ({ globals, userEvent }) => {
    const locale = localeOf(globals);
    window.sharelyWorld?.update({ practiced: [] });
    const title = await screen.findByText(translate(locale, "practice.title"));
    await userEvent.keyboard("{Control>}c{/Control}");
    await expect(title).toBeVisible();
    await userEvent.keyboard("{Control>}{Shift>}c{/Shift}{/Control}");
    await expect(title).not.toBeInTheDocument();
    await expect(window.sharelyWorld?.get().items[0]?.body).toBe(
      translate(locale, "practice.sentence"),
    );
  },
});
