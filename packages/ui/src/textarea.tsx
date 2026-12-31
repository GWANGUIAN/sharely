import { type ComponentProps, useId } from "react";
import { cx } from "./cx.ts";
import { FieldFrame, type FieldProps, fieldAttributes, fieldEdge } from "./field.tsx";

export interface TextareaProps
  extends FieldProps,
    Omit<ComponentProps<"textarea">, "aria-invalid"> {
  /** Starts as one line. */
  compact?: boolean;
}

/** Grows with its text up to about eight lines, then scrolls. */
export function Textarea({
  label,
  hideLabel,
  hint,
  error,
  id,
  compact = false,
  className,
  "aria-describedby": describedBy,
  ...props
}: TextareaProps) {
  const generatedId = useId();
  const controlId = id ?? generatedId;
  return (
    <FieldFrame {...{ label, hideLabel, hint, error, controlId, className }}>
      <textarea
        {...props}
        {...fieldAttributes(controlId, { hint, error }, describedBy)}
        className={cx(
          "field-sizing-content max-h-54 w-full resize-none rounded-field border bg-field-bg px-4 py-3 text-input text-ink transition-colors duration-(--motion-fast)",
          "placeholder:text-muted placeholder:opacity-100 focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-45",
          compact ? "min-h-12" : "min-h-24",
          fieldEdge(error),
        )}
      />
    </FieldFrame>
  );
}
