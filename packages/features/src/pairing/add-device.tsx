import { Button, EmptyState, QrCode } from "@sharely/ui";
import { WifiOff } from "lucide-react";
import { useText } from "../locale.tsx";

export interface AddDeviceProps {
  qrValue: string;
  /** Six digits. */
  code: string;
  secondsLeft: number;
  /** The code changed because of wrong tries, not because time ran out. */
  replaced?: boolean;
  offline?: boolean;
  onRetry: () => void;
}

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** The QR code and the digits together, so nobody has to choose a method first. */
export function AddDevice({
  qrValue,
  code,
  secondsLeft,
  replaced = false,
  offline = false,
  onRetry,
}: AddDeviceProps) {
  const text = useText();
  if (offline) {
    return (
      <EmptyState
        image={<WifiOff />}
        title={text("add.offlineTitle")}
        description={text("add.offlineBody")}
        action={<Button onClick={onRetry}>{text("add.retry")}</Button>}
      />
    );
  }
  return (
    <div className="flex flex-col items-center gap-5 text-center">
      <p className="max-w-84 text-body text-muted">{text("add.body")}</p>
      <QrCode value={qrValue} label={text("add.qr")} />
      <div>
        <p className="text-label text-muted">{text("add.code")}</p>
        <p className="font-semibold text-display text-ink tabular-nums">
          {code.slice(0, 3)} {code.slice(3)}
        </p>
        <p className="mt-1 text-label text-muted tabular-nums">
          {text("add.secondsLeft", { time: clock(secondsLeft) })}
        </p>
      </div>
      <p role="status" className="text-label text-warning-text empty:hidden">
        {replaced && text("add.replaced")}
      </p>
      <p className="text-label text-muted">{text("add.getApp")}</p>
    </div>
  );
}
