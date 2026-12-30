import { useMemo } from "react";
import { encode } from "uqr";
import { cx } from "./cx.ts";

export interface QrCodeProps {
  value: string;
  /** Screen reader name. Describe what scanning it does, and never repeat the value. */
  label: string;
  className?: string;
}

/** Empty modules around the code that the QR standard asks for. */
const QUIET_ZONE = 4;

export function QrCode({ value, label, className }: QrCodeProps) {
  const { size, path } = useMemo(() => {
    const code = encode(value, { ecc: "M", border: QUIET_ZONE });
    const cells = code.data.flatMap((row, y) =>
      row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : [])),
    );
    return { size: code.size, path: cells.join("") };
  }, [value]);
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
      className={cx(
        "aspect-square w-56 rounded-field bg-qr-paper forced-color-adjust-none",
        className,
      )}
    >
      <path d={path} className="fill-qr-ink" />
    </svg>
  );
}
