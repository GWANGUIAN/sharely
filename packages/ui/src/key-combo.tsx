import { Fragment } from "react";
import { cx } from "./cx.ts";

export interface KeyComboProps {
  /** Key names in the order they are pressed, for example `["Ctrl", "Shift", "C"]`. */
  keys: readonly string[];
  /** Macs show keys side by side. */
  hasPlus?: boolean;
  className?: string;
}

export function KeyCombo({ keys, hasPlus = true, className }: KeyComboProps) {
  return (
    <kbd
      className={cx(
        "inline-flex flex-wrap items-center gap-1 font-body text-caption text-muted",
        className,
      )}
    >
      {keys.map((key, index) => (
        <Fragment key={key}>
          {hasPlus && index > 0 && "+"}
          <kbd className="inline-grid h-6 min-w-6 place-items-center rounded-key border border-line border-b-2 bg-raised px-1.5 font-body font-semibold text-ink">
            {key}
          </kbd>
        </Fragment>
      ))}
    </kbd>
  );
}
