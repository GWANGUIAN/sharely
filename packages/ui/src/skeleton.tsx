import { cx } from "./cx.ts";

export interface SkeletonProps {
  shape?: "text" | "circle";
  /** Sets the size. */
  className?: string;
}

/** Holds the place of content that is loading. Say what is loading in the area around it. */
export function Skeleton({ shape = "text", className }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cx(
        "min-h-4 animate-breathe bg-line motion-reduce:animate-none forced-colors:border",
        shape === "circle" ? "rounded-full" : "rounded-key",
        className,
      )}
    />
  );
}
