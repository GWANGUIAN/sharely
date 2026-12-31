import { Fragment } from "react";
import { cx } from "./cx.ts";

const sizes = {
  md: { combo: "gap-1 text-caption", key: "h-6 min-w-6 rounded-key px-1.5" },
  lg: { combo: "gap-1.5 text-input", key: "h-11 min-w-11 rounded-button px-3" },
} as const;

export interface KeyComboProps {
  /** Key names in the order they are pressed, for example `["Ctrl", "Shift", "C"]`. */
  keys: readonly string[];
  /** Macs show keys side by side. */
  hasPlus?: boolean;
  size?: keyof typeof sizes;
  className?: string;
}

export function KeyCombo({ keys, hasPlus = true, size = "md", className }: KeyComboProps) {
  return (
    <kbd
      className={cx(
        "inline-flex flex-wrap items-center font-body text-muted",
        sizes[size].combo,
        className,
      )}
    >
      {keys.map((key, index) => (
        <Fragment key={key}>
          {hasPlus && index > 0 && "+"}
          <kbd
            className={cx(
              "inline-grid place-items-center border border-line border-b-2 bg-raised font-body font-semibold text-ink",
              sizes[size].key,
            )}
          >
            {key}
          </kbd>
        </Fragment>
      ))}
    </kbd>
  );
}
