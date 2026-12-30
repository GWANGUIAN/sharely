import { Check } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { cx } from "./cx.ts";

export interface ChipProps extends Omit<ComponentProps<"button">, "aria-pressed" | "onChange"> {
  selected: boolean;
  onSelectedChange?: (selected: boolean) => void;
  /** Decorative icon. A check takes its place while the chip is selected. */
  icon?: ReactNode;
}

/** A filter or a receiving device that can be switched on and off. */
export function Chip({
  selected,
  onSelectedChange,
  icon,
  className,
  children,
  ...props
}: ChipProps) {
  return (
    <button
      {...props}
      type="button"
      aria-pressed={selected}
      onClick={() => onSelectedChange?.(!selected)}
      className={cx(
        "focus-ring inline-flex min-h-9 max-w-full shrink-0 select-none items-center gap-1.5 rounded-chip border px-3.5 py-1 text-label transition-colors duration-(--motion-fast) disabled:opacity-45 pointer-coarse:min-h-11",
        selected
          ? "border-accent-text bg-accent-soft font-semibold text-ink"
          : "border-line-strong bg-raised text-ink hover:bg-raised-hover",
        className,
      )}
    >
      {(selected || icon) && (
        <span
          aria-hidden="true"
          className={cx("shrink-0 *:size-4", selected ? "text-accent-text" : "text-muted")}
        >
          {selected ? <Check /> : icon}
        </span>
      )}
      <span className="truncate">{children}</span>
    </button>
  );
}
