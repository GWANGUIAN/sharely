import { translate } from "@sharely/i18n";
import { useState } from "react";
import { expect, screen, waitFor } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { demoText, localeOf } from "./demo-text.ts";
import { DesktopScene } from "./desktop-scene.tsx";
import { Stage } from "./stage.tsx";
import { createWorld } from "./world.ts";

const meta = preview.meta({
  title: "Flows/3 Shortcuts",
  parameters: { controls: { disable: true } },
});

/** The settings are behind the gear of the Sharely window. */
export const DesktopAndSettings = meta.story({
  tags: ["!test"],
  render: (_, { globals }) => (
    <Stage
      desktop
      scene="few"
      devices={["windows"]}
      locale={localeOf(globals)}
      theme={String(globals.theme)}
    />
  ),
});

function DesktopAlone({ locale }: { locale: "ko" | "en" }) {
  const [store] = useState(() => {
    window.sharelyWorld = createWorld({ locale, scene: "few" });
    return window.sharelyWorld;
  });
  return (
    <main className="flex p-4">
      <DesktopScene {...{ store, locale }} />
    </main>
  );
}

export const Desktop = meta.story({
  render: (_, { globals }) => <DesktopAlone locale={localeOf(globals)} />,
  play: async ({ globals, step, userEvent }) => {
    const locale = localeOf(globals);
    const demo = demoText(locale);
    const items = () => window.sharelyWorld?.get().items.length;
    await step("offers to leave Chrome alone, and then does", async () => {
      await userEvent.click(screen.getByRole("radio", { name: "Chrome" }));
      await userEvent.click(screen.getByRole("button", { name: demo.copy }));
      await expect(items()).toBe(6);
      await userEvent.click(
        await screen.findByRole("button", {
          name: translate(locale, "hud.yield", { app: "Chrome" }),
        }),
      );
      await userEvent.click(screen.getByRole("button", { name: demo.copy }));
      await expect(items()).toBe(6);
      await expect(screen.getByText(demo.passed.replace("{app}", "Chrome"))).toBeVisible();
    });
    await step("never sends a password without asking", async () => {
      await userEvent.click(screen.getByRole("radio", { name: "1Password" }));
      await userEvent.click(screen.getByRole("button", { name: demo.copy }));
      const answer = await screen.findByText(translate(locale, "hud.protected"));
      // It fades in.
      await waitFor(() => expect(answer).toBeVisible());
      await expect(items()).toBe(6);
    });
    await step("pastes an earlier item with the keyboard", async () => {
      await userEvent.click(screen.getByRole("radio", { name: "Notepad" }));
      screen.getByRole("region", { name: demo.desktop }).focus();
      await userEvent.keyboard("{Control>}{Shift>}[Space]{/Shift}{/Control}");
      await expect(
        await screen.findByRole("combobox", { name: translate(locale, "panel.search") }),
      ).toHaveFocus();
      await userEvent.keyboard("wi-fi{Enter}");
      await expect(screen.getByLabelText<HTMLTextAreaElement>(demo.target).value).toContain(
        "sharely-guest",
      );
    });
  },
});
