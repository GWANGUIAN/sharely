import type { AppCore } from "@sharely/features";
import { translator } from "@sharely/i18n";
import type { Unsubscribe } from "@sharely/platform";
import type { DesktopSettingsStore } from "./desktop-settings.ts";
import { type Native, oneOf, run, system } from "./native/native.ts";
import type { System } from "./ports.ts";

const ignored = oneOf(["unavailable"], "unavailable");

/** Keeps the icon next to the clock up to date, and explains it once. */
export function followTray(
  native: Native,
  app: AppCore,
  settings: DesktopSettingsStore,
  os: System,
) {
  let stopSpace: Unsubscribe = () => undefined;
  let shown = "";

  const isConnected = () => {
    const phase = app.phase.get();
    if (phase.step !== "home") return true; // Nothing to be connected to yet.
    const { step } = phase.space.status.get();
    return step !== "offline" && step !== "stopped";
  };
  const update = () => {
    const text = translator(app.locale.get());
    const isOnline = isConnected();
    const state = {
      open: text("tray.open"),
      quit: text(os === "macos" ? "menu.quit" : "tray.quit"),
      tooltip: text(isOnline ? "tray.online" : "tray.offline"),
      isOnline,
    };
    if (shown === JSON.stringify(state)) return;
    shown = JSON.stringify(state);
    void run(native, system({ do: "tray", state }), ignored);
  };
  const follow = () => {
    stopSpace();
    const phase = app.phase.get();
    stopSpace = phase.step === "home" ? phase.space.status.subscribe(update) : () => undefined;
    update();
  };
  app.phase.subscribe(follow);
  app.locale.subscribe(update);
  follow();

  const keepRunning = () => {
    const on = settings.get().keepRunning;
    void run(native, system({ do: "keep-running", on }), ignored);
  };
  settings.subscribe(keepRunning);
  keepRunning();

  native.subscribe((event) => {
    if (event.type === "hidden" && !settings.get().toldAboutTray) void explain();
  });
  const explain = async () => {
    const text = translator(app.locale.get());
    const shown = await app.ports.notifications.show({
      id: "still-on",
      title: text("tray.stillOnTitle"),
      body: text(os === "macos" ? "tray.stillOnBodyMac" : "tray.stillOnBody"),
    });
    if (shown.ok) await settings.change({ toldAboutTray: true });
  };
}
