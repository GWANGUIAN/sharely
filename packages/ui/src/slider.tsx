import { Slider as Primitive } from "radix-ui";
import { useState } from "react";
import { cx } from "./cx.ts";

export interface SliderProps {
  label: string;
  min: number;
  max: number;
  step?: number;
  value?: number;
  defaultValue?: number;
  onValueChange?: (value: number) => void;
  /** Turns the number into text such as "25 MB", shown and read aloud. */
  formatValue?: (value: number) => string;
  disabled?: boolean;
  className?: string;
}

export function Slider({
  label,
  min,
  max,
  step = 1,
  value,
  defaultValue = min,
  onValueChange,
  formatValue = String,
  disabled = false,
  className,
}: SliderProps) {
  const [ownValue, setOwnValue] = useState(defaultValue);
  const current = value ?? ownValue;
  const text = formatValue(current);
  return (
    <div className={cx("flex flex-col gap-1", className)}>
      {/* The thumb carries the name and value for screen readers. */}
      <div aria-hidden="true" className="flex justify-between gap-4 text-label">
        <span className={cx("font-semibold", disabled ? "text-muted" : "text-ink")}>{label}</span>
        <span className="shrink-0 text-muted tabular-nums">{text}</span>
      </div>
      <Primitive.Root
        {...{ min, max, step, disabled }}
        value={[current]}
        onValueChange={([next = current]) => {
          setOwnValue(next);
          onValueChange?.(next);
        }}
        className="relative flex h-8 touch-none select-none items-center data-disabled:opacity-45 pointer-coarse:h-11"
      >
        <Primitive.Track className="relative h-2 grow rounded-full border border-line-strong bg-field">
          <Primitive.Range className="absolute h-full rounded-full bg-accent-text forced-colors:bg-[Highlight]" />
        </Primitive.Track>
        <Primitive.Thumb
          aria-label={label}
          aria-valuetext={text}
          className="focus-ring block size-5 rounded-full border-2 border-accent-text bg-raised shadow-button"
        />
      </Primitive.Root>
    </div>
  );
}
