import { openApp, SharelyApp } from "@sharely/features";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createCamera } from "./adapters/scanner.ts";
import { createNotifications } from "./adapters/system.ts";
import { followBack } from "./back.ts";
import { startHandover } from "./handover.ts";
import { connectNative, ignored, run } from "./native/native.ts";
import { followOpened } from "./opened.ts";
import { createPorts, start } from "./ports.ts";
import { followPush } from "./push.ts";
import { PhoneSettings } from "./screens/phone-settings.tsx";
import { Viewfinder } from "./screens/viewfinder.tsx";

const { sharelyNative } = window;
if (!sharelyNative) throw new Error("the page runs only in the Android app");

const native = connectNative(sharelyNative);
const camera = createCamera(native);
const { port: notifications, opened } = createNotifications(native);
const openedItems = followOpened(native, opened);
const handover = await startHandover(native, window, openedItems.show);
const started = await start(native);
const ports = createPorts(native, { started, handover, camera, notifications });
const app = await openApp(ports);
handover.follow(app);
openedItems.follow(app);
followBack(native, app, document);
void followPush(native, app);
// Events from before this moment come now.
await run(native, { do: "listen" }, ignored);

const root = document.getElementById("root");
if (!root) throw new Error("the page has no root");
const { lifecycle } = handover;
const slots = {
  viewfinder: <Viewfinder camera={camera} />,
  settings: <PhoneSettings {...{ native, app, started, lifecycle }} />,
};
createRoot(root).render(
  <StrictMode>
    <SharelyApp app={app} slots={slots} />
  </StrictMode>,
);
