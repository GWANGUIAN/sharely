import { openApp, SharelyApp, watchOverlays } from "@sharely/features";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { openDesktopSettings } from "./desktop-settings.ts";
import { followMenu } from "./menu.ts";
import { connectNative } from "./native/tauri.ts";
import { linkOverlays } from "./overlay-link.ts";
import { createPorts, start } from "./ports.ts";
import { followTray } from "./tray.ts";
import { ComputerSettings } from "./window/computer-settings.tsx";
import { tameBrowser } from "./window/tame-browser.ts";
import { MacTitleBar, TitleBar } from "./window/title-bar.tsx";

const TITLE_BAR = "32px";

const native = await connectNative();
const started = await start(native);
const { deviceName, system, isMaximized, isFullScreen, isInFront } = started;
const isMac = system === "macos";
const overlayLink = linkOverlays(native);
const { languages } = navigator;
const { ports, tellLifecycle } = createPorts(native, {
  deviceName,
  system,
  languages,
  focusIsBack: overlayLink.settled,
  updatesFrom: started.canUpdate ? started.version : null,
});
const settings = await openDesktopSettings(ports.preferences);
const app = await openApp(ports);
// The app thinks that it is in front until it hears something else.
if (!isInFront) tellLifecycle("paused");
overlayLink.follow(watchOverlays(app));
followTray(native, app, settings, system);
if (isMac) followMenu(native, app);
tameBrowser(document);

document.documentElement.style.setProperty("--title-bar", TITLE_BAR);
const root = document.getElementById("root");
if (!root) throw new Error("the page has no root");
const slots = {
  titleBar: isMac ? (
    <MacTitleBar native={native} wasFullScreen={isFullScreen} />
  ) : (
    <TitleBar native={native} wasMaximized={isMaximized} />
  ),
  settings: <ComputerSettings {...{ native, settings, system }} wasInDock={started.isInDock} />,
};
createRoot(root).render(
  <StrictMode>
    <SharelyApp app={app} slots={slots} />
  </StrictMode>,
);
