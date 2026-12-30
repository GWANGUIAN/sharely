import type { ReactNode } from "react";
import { cx } from "./cx.ts";

export interface ListRowProps {
  /** An `Avatar`, icon or thumbnail. */
  leading?: ReactNode;
  title: string;
  description?: ReactNode;
  /** Makes the whole row one button, named after the title. */
  onPress?: () => void;
  /** Buttons or a status at the end. They work on their own, separately from the row. */
  trailing?: ReactNode;
  className?: string;
  /** Extra content below the text, for example a `Progress`. */
  children?: ReactNode;
}

/** One line of a list. Put it in an `li` when there are several. */
export function ListRow({
  leading,
  title,
  description,
  onPress,
  trailing,
  className,
  children,
}: ListRowProps) {
  const titleClass = "line-clamp-2 text-left font-semibold text-body text-ink";
  return (
    <div
      className={cx(
        "relative flex min-h-16 items-center gap-3.5 rounded-card px-3.5 py-2.5 transition-colors duration-(--motion-fast)",
        "has-[[data-row]:focus-visible]:outline-2 has-[[data-row]:focus-visible]:outline-focus",
        onPress && "hover:bg-raised-hover",
        className,
      )}
    >
      {leading && <div className="shrink-0">{leading}</div>}
      <div className="min-w-0 flex-1">
        {onPress ? (
          <button
            type="button"
            data-row=""
            onClick={onPress}
            className="block max-w-full outline-none after:absolute after:inset-0 after:rounded-card"
          >
            <span className={titleClass}>{title}</span>
          </button>
        ) : (
          <p className={titleClass}>{title}</p>
        )}
        {description && <p className="mt-0.5 text-label text-muted">{description}</p>}
        {children && <div className="mt-2">{children}</div>}
      </div>
      {trailing && <div className="relative z-10 flex shrink-0 items-center gap-1">{trailing}</div>}
    </div>
  );
}
