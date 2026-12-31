import { openApp, SharelyApp } from "@sharely/features";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createCamera } from "./adapters/camera.ts";
import { closeNotifications } from "./adapters/notifications.ts";
import { followForeground } from "./foreground.ts";
import { createPorts } from "./ports.ts";
import { followPush } from "./push.ts";
import { relay } from "./relay.ts";
import { PushStatus } from "./screens/push-status.tsx";
import { Viewfinder } from "./screens/viewfinder.tsx";
import { tidyFiles } from "./storage/tidy-files.ts";
import { registerWorker, takeOver } from "./worker-link.ts";

export async function startApp(root: HTMLElement, deviceName: string): Promise<void> {
  const known = await navigator.serviceWorker?.getRegistration();
  if (known && (await takeOver(known))) return location.reload();
  const registration = registerWorker();

  const foreground = followForeground(document, window);
  const camera = createCamera();
  const { ports, files } = createPorts({ deviceName, foreground, camera, registration });
  const filesAtStart = await files.refs();
  const app = await openApp(ports);
  foreground.follow(app);
  tidyFiles(files, app, filesAtStart);
  const push = followPush({ app, transport: relay.transport, registration });

  const onVisible = async () => {
    const worker = await registration;
    await closeNotifications(worker);
    // Only looks. What it finds waits for the next start.
    await worker?.update().catch(() => undefined);
  };
  foreground.lifecycle.subscribe((event) => {
    if (event === "resumed") void onVisible();
  });
  void onVisible();
  // Without this, iOS may clear the storage of an app that was not used for long.
  void navigator.storage.persist();

  const slots = {
    viewfinder: <Viewfinder camera={camera} />,
    notificationStatus: <PushStatus push={push} />,
  };
  createRoot(root).render(
    <StrictMode>
      <SharelyApp app={app} slots={slots} />
    </StrictMode>,
  );
}
