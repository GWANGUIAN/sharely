import { translate } from "@sharely/i18n";
import { expect, fireEvent, screen, waitFor } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { demoText, localeOf } from "./demo-text.ts";
import { DesktopScene } from "./desktop-scene.tsx";
import { membersOf } from "./device-app.tsx";
import { Stage } from "./stage.tsx";
import { demoWorld, useNewWorld } from "./use-demo-world.ts";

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
  const world = useNewWorld({ locale, scene: "few", members: membersOf("few") });
  return <main className="flex p-4">{world && <DesktopScene {...{ world, locale }} />}</main>;
}

export const Desktop = meta.story({
  render: (_, { globals }) => <DesktopAlone locale={localeOf(globals)} />,
  play: async ({ globals, step, userEvent }) => {
    const locale = localeOf(globals);
    const demo = demoText(locale);
    const space = await (await demoWorld()).spaceOf("windows");
    const items = () => space.entries.get().length;
    await screen.findByRole("region", { name: demo.desktop });
    await step("offers to leave Chrome alone, and then does", async () => {
      await userEvent.click(screen.getByRole("radio", { name: "Chrome" }));
      await userEvent.click(screen.getByRole("button", { name: demo.copy }));
      await waitFor(() => expect(items()).toBe(6));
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
    await step("shows what it pastes while the keys are held", async () => {
      await userEvent.click(screen.getByRole("radio", { name: "Notepad" }));
      screen.getByRole("region", { name: demo.desktop }).focus();
      const target = screen.getByLabelText<HTMLTextAreaElement>(demo.target);
      await userEvent.keyboard("{Control>}{Shift>}[KeyV>]");
      const preview = await screen.findByRole("region", {
        name: translate(locale, "pastePreview.title"),
      });
      await expect(preview).toHaveTextContent("1 / ");
      await userEvent.keyboard("[ArrowRight][ArrowRight][ArrowLeft]");
      await expect(preview).toHaveTextContent("2 / ");
      await expect(target.value).toBe("");
      await userEvent.keyboard("[/KeyV]{/Shift}{/Control}");
      await waitFor(() => expect(target.value).not.toBe(""));
      await expect(preview).not.toBeInTheDocument();
    });
    await step("pastes an earlier item with the keyboard", async () => {
      await userEvent.click(screen.getByRole("radio", { name: "Notepad" }));
      screen.getByRole("region", { name: demo.desktop }).focus();
      await userEvent.keyboard("{Control>}{Shift>}[Space]{/Shift}{/Control}");
      await expect(
        await screen.findByRole("combobox", { name: translate(locale, "panel.search") }),
      ).toHaveFocus();
      const [first, , third] = screen.getAllByRole("option");
      if (!first || !third) throw new Error("the panel shows too little");
      const rest = { screenX: 5, screenY: 5 };
      fireEvent.mouseMove(first, rest);
      await expect(first).toHaveAttribute("aria-selected", "false");
      fireEvent.mouseMove(third, { ...rest, screenY: 6 });
      await waitFor(() => expect(third).toHaveAttribute("aria-selected", "true"));
      await userEvent.keyboard("wi-fi{Enter}");
      await expect(screen.getByLabelText<HTMLTextAreaElement>(demo.target).value).toContain(
        "sharely-guest",
      );
    });
  },
});
