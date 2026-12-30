import { translator } from "@sharely/i18n";
import { expect, screen, waitFor } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { localeOf } from "./demo-text.ts";
import { DeviceApp } from "./device-app.tsx";
import { demoWorld } from "./use-demo-world.ts";

const meta = preview.meta({
  title: "Flows/Items",
  component: DeviceApp,
  args: { kind: "windows", scene: "few", locale: "ko" },
  parameters: { controls: { disable: true }, hasOwnToasts: true },
  render: (args, { globals }) => <DeviceApp {...args} locale={localeOf(globals)} />,
});

export const CopiesLatest = meta.story({
  args: { kind: "android" },
  play: async ({ globals, userEvent }) => {
    const text = translator(localeOf(globals));
    const world = await demoWorld();
    const newest = (await world.spaceOf("android")).entries.get()[0]?.body ?? "";
    await userEvent.click(
      await screen.findByRole("button", { name: `${text("item.copy")}: ${newest}` }),
    );
    await expect(
      await screen.findByRole("button", { name: `${text("item.copied")}: ${newest}` }),
    ).toBeVisible();
    await expect(world.deviceOf("android").clipboard.text).toBe(newest);
  },
});

export const SendsToOne = meta.story({
  play: async ({ globals, step, userEvent }) => {
    const text = translator(localeOf(globals));
    const world = await demoWorld();
    const newestOf = async (kind: "macos" | "android") =>
      (await world.spaceOf(kind)).entries.get()[0]?.body;
    await step("sends only to the picked device", async () => {
      await userEvent.click(await screen.findByRole("button", { name: text("compose.toAll") }));
      await userEvent.click(await screen.findByRole("checkbox", { name: "MacBook Air" }));
      await userEvent.keyboard("{Escape}");
      await userEvent.type(
        screen.getByLabelText(text("compose.label")),
        "only for the phone{Enter}",
      );
      await waitFor(async () => expect(await newestOf("android")).toBe("only for the phone"));
    });
    await step("goes back to every device", async () => {
      await expect(screen.getByRole("button", { name: text("compose.toAll") })).toBeVisible();
      await userEvent.type(screen.getByLabelText(text("compose.label")), "for everyone{Enter}");
      await waitFor(async () => expect(await newestOf("macos")).toBe("for everyone"));
      const { entries } = await world.spaceOf("macos");
      await expect(entries.get().map(({ body }) => body)).not.toContain("only for the phone");
    });
  },
});

export const SearchesAndUndoes = meta.story({
  args: { scene: "many" },
  play: async ({ globals, step, userEvent }) => {
    const text = translator(localeOf(globals));
    const { entries } = await (await demoWorld()).spaceOf("windows");
    await step("draws only the rows that are close", async () => {
      await expect(await screen.findByText(text("timeline.today"))).toBeVisible();
      await expect(entries.get()).toHaveLength(1000);
      await expect(document.querySelectorAll("[data-index]").length).toBeLessThan(60);
    });
    await step("finds the oldest of 1,000 items", async () => {
      await userEvent.click(screen.getByRole("button", { name: text("timeline.search") }));
      await userEvent.keyboard("1000");
      await expect(await screen.findByText(text("timeline.count", { count: 1 }))).toBeVisible();
    });
    await step("says so when nothing matches, and offers a way back", async () => {
      await userEvent.keyboard("zzz");
      await userEvent.click(await screen.findByRole("button", { name: text("timeline.clear") }));
      await expect(await screen.findByText(text("timeline.today"))).toBeVisible();
    });
    await step("brings a deleted item back", async () => {
      const [more] = screen.getAllByRole("button", { name: new RegExp(`^${text("item.more")}`) });
      if (!more) throw new Error("No item menu");
      await userEvent.click(more);
      await userEvent.click(await screen.findByRole("menuitem", { name: text("item.delete") }));
      await waitFor(() => expect(entries.get()).toHaveLength(999));
      await userEvent.click(await screen.findByRole("button", { name: text("item.undo") }));
      await waitFor(() => expect(entries.get()).toHaveLength(1000));
    });
  },
});

export const EveryState = meta.story({
  args: { scene: "states" },
  play: async ({ globals, step, userEvent }) => {
    const text = translator(localeOf(globals));
    const world = await demoWorld();
    await step("shows what can be done about each", async () => {
      await expect(await screen.findByRole("button", { name: text("item.resume") })).toBeVisible();
      await expect(screen.getByRole("button", { name: text("item.download") })).toBeVisible();
      await expect(screen.getByRole("button", { name: text("item.chooseFile") })).toBeVisible();
    });
    await step("names the device that is off", async () => {
      world.deviceOf("macos").network.offline();
      const { devices } = await world.spaceOf("windows");
      await waitFor(() => expect(devices.get().filter(({ isOnline }) => isOnline)).toHaveLength(2));
      await userEvent.type(screen.getByLabelText(text("compose.label")), "later{Enter}");
      await expect(
        await screen.findByText(text("item.pending", { devices: "MacBook Air" })),
      ).toBeVisible();
    });
  },
});

export const NothingYet = meta.story({ args: { kind: "android", scene: "empty" } });

export const WithoutConnection = meta.story({
  play: async ({ globals, step, userEvent }) => {
    const text = translator(localeOf(globals));
    const world = await demoWorld();
    await screen.findByLabelText(text("compose.label"));
    await step("says so, and keeps what is sent", async () => {
      world.setOffline(true);
      await expect(await screen.findByText(text("home.offlineBody"))).toBeVisible();
      await userEvent.type(screen.getByLabelText(text("compose.label")), "from the train{Enter}");
      await expect(await screen.findByText(text("item.waiting"))).toBeVisible();
    });
    await step("sends it as soon as there is a connection", async () => {
      world.setOffline(false);
      await userEvent.click(screen.getByRole("button", { name: text("home.checkAgain") }));
      const { entries } = await world.spaceOf("android");
      await waitFor(() => expect(entries.get()[0]?.body).toBe("from the train"));
      await waitFor(() => expect(screen.queryByText(text("home.offlineBody"))).toBeNull());
    });
  },
});

export const FromNotification = meta.story({
  args: { kind: "android" },
  play: async ({ globals, userEvent }) => {
    const text = translator(localeOf(globals));
    const world = await demoWorld();
    await screen.findByRole("button", { name: text("compose.clipboard") });
    world.deviceOf("android").lifecycle.emit("paused");
    world.isLocked.set(true);
    await (await world.spaceOf("windows")).sending.send("from the PC", "all");
    await userEvent.click(
      await screen.findByRole("button", { name: new RegExp(text("notice.tapToCopy")) }),
    );
    await expect(
      await screen.findByRole("button", { name: `${text("item.copied")}: from the PC` }),
    ).toBeVisible();
  },
});
