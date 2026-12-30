import { Button, EmptyState, IconButton } from "@sharely/ui";
import { ArrowLeft, CameraOff, QrCode, WifiOff } from "lucide-react";
import type { ReactNode } from "react";
import { useText } from "../locale.tsx";

export interface ScanScreenProps {
  state: "ready" | "denied" | "offline" | "wrong";
  /** The live camera picture. */
  viewfinder: ReactNode;
  onBack: () => void;
  onUseCode: () => void;
  onRetry: () => void;
}

export function ScanScreen({ state, viewfinder, onBack, onUseCode, onRetry }: ScanScreenProps) {
  const text = useText();
  const useCode = <Button onClick={onUseCode}>{text("scan.useCode")}</Button>;
  return (
    <div className="mx-auto flex w-full max-w-110 flex-1 flex-col gap-5 px-5 py-5">
      <div className="flex items-center gap-2">
        <IconButton label={text("scan.back")} onClick={onBack} className="-ml-2">
          <ArrowLeft />
        </IconButton>
        <h1 className="font-semibold text-heading">{text("scan.title")}</h1>
      </div>
      {state === "ready" && (
        <>
          <div className="relative grid aspect-square w-full place-items-center overflow-hidden rounded-brand-card border border-line-strong bg-field">
            {viewfinder}
          </div>
          <p className="text-center text-body">{text("scan.body")}</p>
          <div className="mt-auto flex justify-center">{useCode}</div>
        </>
      )}
      {state === "denied" && (
        <EmptyState
          image={<CameraOff />}
          title={text("scan.deniedTitle")}
          description={text("scan.deniedBody")}
          action={useCode}
        />
      )}
      {state === "wrong" && (
        <EmptyState
          image={<QrCode />}
          title={text("scan.wrongTitle")}
          description={text("scan.wrongBody")}
          action={<Button onClick={onRetry}>{text("scan.retry")}</Button>}
        />
      )}
      {state === "offline" && (
        <EmptyState
          image={<WifiOff />}
          title={text("scan.offlineTitle")}
          description={text("scan.offlineBody")}
          action={<Button onClick={onRetry}>{text("scan.retry")}</Button>}
        />
      )}
    </div>
  );
}
