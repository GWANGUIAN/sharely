import { Button } from "@sharely/ui";
import { type ReactNode, useState } from "react";
import type { AppContext } from "../app/context.ts";
import { useValue } from "../hooks.ts";
import { useText } from "../locale.tsx";
import type { Space } from "../state/space.ts";

/** What keeps this device from sharing, with the way out of it. */
export function Banners({ app, space }: { app: AppContext; space: Space }) {
  const text = useText();
  const status = useValue(space.status);
  const isStorageFull = useValue(app.isStorageFull);
  return (
    <>
      {status.step === "offline" && <Offline space={space} />}
      {status.step === "stopped" && <Stopped {...{ app, space }} reason={status.reason} />}
      {isStorageFull && <Banner>{text("home.storageFull")}</Banner>}
    </>
  );
}

function Offline({ space }: { space: Space }) {
  const text = useText();
  const isTrying = useValue(space.isTrying);
  // The button only spins for the person who pressed it, not for the attempts in between.
  const [hasAsked, setHasAsked] = useState(false);
  if (hasAsked && !isTrying) setHasAsked(false);
  return (
    <Banner
      action={
        <Button
          size="sm"
          loading={hasAsked}
          onClick={() => {
            space.checkConnection();
            setHasAsked(space.isTrying.get());
          }}
        >
          {text("home.checkAgain")}
        </Button>
      }
    >
      {text("home.offlineBody")}
    </Banner>
  );
}

interface StoppedProps {
  app: AppContext;
  space: Space;
  reason: Extract<ReturnType<Space["status"]["get"]>, { step: "stopped" }>["reason"];
}

function Stopped({ app, space, reason }: StoppedProps) {
  const text = useText();
  const connectAgain = (
    <Button size="sm" onClick={() => void space.forget()}>
      {text("home.connectAgain")}
    </Button>
  );
  switch (reason) {
    case "replaced":
      return (
        <Banner
          action={
            <Button size="sm" onClick={space.takeOver}>
              {text("home.useHere")}
            </Button>
          }
        >
          {text("home.replacedBody")}
        </Banner>
      );
    case "removed":
      return <Banner action={connectAgain}>{text("home.removedBody")}</Banner>;
    case "untrusted":
      return <Banner action={connectAgain}>{text("home.untrustedBody")}</Banner>;
    case "upgrade-required":
      return (
        <Banner
          action={
            app.ports.updater && (
              <Button size="sm" onClick={() => void app.update()}>
                {text("home.update")}
              </Button>
            )
          }
        >
          {text("home.updateBody")}
        </Banner>
      );
  }
}

function Banner({ action, children }: { action?: ReactNode; children: ReactNode }) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-3 rounded-card bg-warning-soft px-4 py-2.5 text-label text-warning-text"
    >
      <p className="min-w-40 flex-1">{children}</p>
      {action}
    </div>
  );
}
