import { cx } from "./cx.ts";

export interface SpinnerProps {
  className?: string;
}

/**
 * The two halves of the logo passing over each other. It has no text of its own,
 * so the component that shows it must say what is happening.
 */
export function Spinner({ className }: SpinnerProps) {
  return (
    <svg viewBox="0 0 20 14" aria-hidden="true" className={cx("h-3.5 w-5 fill-current", className)}>
      <circle
        cx="13"
        cy="7"
        r="5"
        className="animate-pass-left opacity-60 motion-reduce:animate-breathe"
      />
      <circle
        cx="7"
        cy="7"
        r="5"
        className="animate-pass-right opacity-60 motion-reduce:animate-breathe"
      />
    </svg>
  );
}
