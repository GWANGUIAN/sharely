import { Progress as Primitive } from "radix-ui";
import { cx } from "./cx.ts";

export interface ProgressProps {
  /** What is in progress, for screen readers. */
  label: string;
  /** From 0 to 100, or `null` when the amount is not known yet. */
  value: number | null;
  className?: string;
}

export function Progress({ label, value, className }: ProgressProps) {
  const percent = value === null ? null : Math.min(100, Math.max(0, value));
  return (
    <Primitive.Root
      value={percent}
      aria-label={label}
      getValueLabel={(current) => `${Math.round(current)}%`}
      className={cx(
        "h-2 overflow-hidden rounded-full border border-line-strong bg-field",
        className,
      )}
    >
      <Primitive.Indicator
        className={cx(
          "h-full origin-left rounded-full bg-accent-text forced-colors:bg-[Highlight]",
          percent === null
            ? "animate-breathe"
            : "transition-transform duration-(--motion-base) motion-reduce:transition-none",
        )}
        style={{ transform: `translateX(${(percent ?? 100) - 100}%)` }}
      />
    </Primitive.Root>
  );
}
