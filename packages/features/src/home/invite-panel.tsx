import { Button, EmptyState, Spinner } from "@sharely/ui";
import { CircleAlert, ImageOff, MonitorSmartphone, WifiOff } from "lucide-react";
import { type ReactNode, useEffect } from "react";
import type { AppContext } from "../app/context.ts";
import { useSecondsUntil, useValue } from "../hooks.ts";
import { useText } from "../locale.tsx";
import { AddDevice, AddDeviceLoading } from "../pairing/add-device.tsx";
import { PicturePicker } from "../pairing/pictures.tsx";
import type { InvitingFailure, InvitingState } from "../state/inviting.ts";
import type { Space } from "../state/space.ts";

const failureIcons: Record<InvitingFailure, ReactNode> = {
  mismatch: <ImageOff />,
  left: <MonitorSmartphone />,
  full: <MonitorSmartphone />,
  unavailable: <CircleAlert />,
};

/** Lets another device in. The code is only valid while this is on the screen. */
export function InvitePanel({ app, space }: { app: AppContext; space: Space }) {
  const text = useText();
  const { inviting } = space;
  const state = useValue(inviting.state);
  useEffect(() => {
    inviting.open();
    return inviting.close;
  }, [inviting]);

  switch (state.step) {
    case "preparing":
      return <AddDeviceLoading />;
    case "showing":
      return <Code {...{ app, state }} />;
    case "comparing":
      return (
        <PicturePicker
          device={state.guest.name}
          choices={state.choices}
          onPick={(pictures) => inviting.choose(pictures)}
        />
      );
    case "adding": {
      const { name } = state.guest;
      return (
        <div role="status" className="flex flex-col items-center gap-3 py-10 text-center">
          <Spinner className="text-accent-text" />
          <h2 className="font-semibold text-heading">
            {text(state.isConfirming ? "joined.other" : "add.adding", { device: name })}
          </h2>
          {state.isConfirming && (
            <p className="text-body text-muted">{text("add.confirmBody", { device: name })}</p>
          )}
        </div>
      );
    }
    case "offline":
      return (
        <EmptyState
          image={<WifiOff />}
          title={text("add.offlineTitle")}
          description={text("add.offlineBody")}
          action={<Button onClick={space.checkConnection}>{text("add.retry")}</Button>}
        />
      );
    case "failed":
      return (
        <EmptyState
          image={failureIcons[state.reason]}
          title={text(`add.${state.reason}Title`)}
          description={text(`add.${state.reason}Body`)}
          action={<Button onClick={inviting.retry}>{text("add.newCode")}</Button>}
        />
      );
  }
}

interface CodeProps {
  app: AppContext;
  state: Extract<InvitingState, { step: "showing" }>;
}

function Code({ app, state }: CodeProps) {
  const { link, code, expiresAt, isReplaced } = state;
  const secondsLeft = useSecondsUntil(app.ports.client.clock, expiresAt);
  return <AddDevice qrValue={link} {...{ code, secondsLeft }} replaced={isReplaced} />;
}
