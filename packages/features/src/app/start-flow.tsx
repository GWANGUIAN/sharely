import { Button, Spinner } from "@sharely/ui";
import { type ReactNode, useEffect, useState } from "react";
import { useValue } from "../hooks.ts";
import { useText } from "../locale.tsx";
import { ConfirmConnection, PicturesToMatch } from "../pairing/pictures.tsx";
import { RecoverScreen } from "../pairing/recover-screen.tsx";
import { ScanScreen } from "../pairing/scan-screen.tsx";
import { StartScreen } from "../pairing/start-screen.tsx";
import type { Start } from "../state/start.ts";

/** From the first screen until this device is in a space. */
export function StartFlow({ start, viewfinder }: { start: Start; viewfinder: ReactNode }) {
  const text = useText();
  const state = useValue(start.state);
  const [prefersCode, setPrefersCode] = useState(false);
  // Turns the camera off when the screen goes away.
  useEffect(() => start.leave, [start]);

  switch (state.step) {
    case "entry":
      return (
        <StartScreen
          onScan={start.canScan ? () => void start.scan() : undefined}
          onEnter={(entry) => void start.enter(entry)}
          focusEntry={prefersCode}
          {...state}
        />
      );
    case "scan":
      return (
        <ScanScreen
          state={state.camera}
          viewfinder={viewfinder}
          onBack={start.back}
          onUseCode={() => {
            setPrefersCode(true);
            start.back();
          }}
          onRetry={() => void start.scan()}
        />
      );
    case "recover":
      return (
        <RecoverScreen {...state} onRecover={() => void start.recover()} onBack={start.back} />
      );
    case "connecting":
      return (
        <div className="m-auto flex flex-col items-center gap-5 px-5 py-10 text-center">
          <Spinner className="text-accent-text" />
          <h1 role="status" className="font-semibold text-heading">
            {text("start.connecting")}
          </h1>
          <Button variant="ghost" onClick={start.cancel}>
            {text("common.cancel")}
          </Button>
        </div>
      );
    case "pictures":
      return state.isConfirming ? (
        <ConfirmConnection onAnswer={start.confirm} />
      ) : (
        <PicturesToMatch set={state.pictures} onCancel={start.cancel} />
      );
  }
}
