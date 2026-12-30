import { type ComponentProps, useId } from "react";
import { cx } from "./cx.ts";
import { FieldFrame, type FieldProps, fieldAttributes, fieldEdge } from "./field.tsx";

export interface TextareaProps
  extends FieldProps,
    Omit<ComponentProps<"textarea">, "aria-invalid"> {}

/** Grows with its text up to about eight lines, then scrolls. */
export function Textarea({
  label,
  hideLabel,
  hint,
  error,
  id,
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
          "field-sizing-content max-h-54 min-h-24 w-full resize-none rounded-field border bg-field-bg px-4 py-3 text-field text-ink transition-colors duration-(--motion-fast)",
          "placeholder:text-muted placeholder:opacity-100 focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-45",
          fieldEdge(error),
        )}
      />
    </FieldFrame>
  );
}
