import { CircleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { cx } from "./cx.ts";

/** What every form control with a label above it accepts. */
export interface FieldProps {
  label: string;
  /** Keeps the label for screen readers only, for example in a search field. */
  hideLabel?: boolean | undefined;
  hint?: string | undefined;
  /** What went wrong and what to do about it. Replaces the hint. */
  error?: string | undefined;
}

interface FieldFrameProps extends FieldProps {
  controlId: string;
  className?: string | undefined;
  children: ReactNode;
}

const messageIdOf = (controlId: string) => `${controlId}-message`;

/** Attributes that connect a control to the message of its `FieldFrame`. */
export function fieldAttributes(
  controlId: string,
  { hint, error }: Pick<FieldProps, "hint" | "error">,
  describedBy?: string,
) {
  const hasMessage = Boolean(error ?? hint);
  return {
    id: controlId,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": cx(describedBy, hasMessage && messageIdOf(controlId)) || undefined,
  };
}

export const fieldEdge = (error: string | undefined) =>
  error ? "border-danger-text" : "border-field-line hover:border-accent-text";

/** The label above a control and the hint or error below it. */
export function FieldFrame({
  label,
  hideLabel = false,
  hint,
  error,
  controlId,
  className,
  children,
}: FieldFrameProps) {
  const message = error ?? hint;
  return (
    <div className={cx("flex flex-col gap-2", className)}>
      <label
        htmlFor={controlId}
        className={cx("font-semibold text-ink text-label", hideLabel && "sr-only")}
      >
        {label}
      </label>
      {children}
      {/* Always present so that screen readers announce an error that appears later. */}
      <p
        id={messageIdOf(controlId)}
        aria-live="polite"
        className={cx(
          "flex gap-1.5 text-label",
          error ? "text-danger-text" : "text-muted",
          !message && "sr-only",
        )}
      >
        {error && <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />}
        <span>{message}</span>
      </p>
    </div>
  );
}
