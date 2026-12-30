import { QrCode, Skeleton } from "@sharely/ui";
import { useText } from "../locale.tsx";

export interface AddDeviceProps {
  qrValue: string;
  /** Six digits. */
  code: string;
  secondsLeft: number;
  /** The code changed because of wrong tries, not because time ran out. */
  replaced?: boolean;
}

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** The QR code and the digits together, so nobody has to choose a method first. */
export function AddDevice({ qrValue, code, secondsLeft, replaced = false }: AddDeviceProps) {
  const text = useText();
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

/** Keeps the place, so that nothing jumps when the code comes. */
export function AddDeviceLoading() {
  const text = useText();
  return (
    <div className="flex flex-col items-center gap-5 text-center">
      <p className="max-w-84 text-body text-muted">{text("add.body")}</p>
      <Skeleton className="size-56 rounded-field" />
      <p role="status" className="text-label text-muted">
        {text("add.preparing")}
      </p>
      <Skeleton className="h-10 w-40" />
    </div>
  );
}
