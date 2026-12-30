import type { ReactNode } from "react";
import { cx } from "./cx.ts";

const tones = {
  neutral: "border-line bg-raised text-ink",
  accent: "border-transparent bg-accent-soft text-accent-text",
  success: "border-transparent bg-success-soft text-success-text",
  warning: "border-transparent bg-warning-soft text-warning-text",
  danger: "border-transparent bg-danger-soft text-danger-text",
  coral: "border-transparent bg-coral-soft text-coral-text",
} as const;

export interface BadgeProps {
  tone?: keyof typeof tones;
  icon?: ReactNode;
  className?: string;
  /** The text must make sense without the colour. */
  children: ReactNode;
}

export function Badge({ tone = "neutral", icon, className, children }: BadgeProps) {
  return (
    <span
      className={cx(
        "inline-flex min-h-6 max-w-full items-center gap-1 rounded-chip border px-2.5 py-0.5 font-semibold text-caption",
        tones[tone],
        className,
      )}
    >
      {icon && (
        <span aria-hidden="true" className="shrink-0 *:size-3.5">
          {icon}
        </span>
      )}
      {children}
    </span>
  );
}
