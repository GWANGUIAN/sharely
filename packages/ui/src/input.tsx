import { type ComponentProps, type ReactNode, useId } from "react";
import { cx } from "./cx.ts";
import { FieldFrame, type FieldProps, fieldAttributes, fieldEdge } from "./field.tsx";

export interface InputProps
  extends FieldProps,
    Omit<ComponentProps<"input">, "aria-invalid" | "size"> {
  /** Decorative icon at the start of the field. */
  icon?: ReactNode;
  /** A button or short text at the end of the field. */
  trailing?: ReactNode;
}

export function Input({
  label,
  hideLabel,
  hint,
  error,
  icon,
  trailing,
  id,
  className,
  "aria-describedby": describedBy,
  ...props
}: InputProps) {
  const generatedId = useId();
  const controlId = id ?? generatedId;
  return (
    <FieldFrame {...{ label, hideLabel, hint, error, controlId, className }}>
      <div
        className={cx(
          "flex min-h-12 items-center gap-2.5 rounded-field border bg-field-bg px-4 transition-colors duration-(--motion-fast)",
          "has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-focus has-[input:disabled]:opacity-45",
          fieldEdge(error),
        )}
      >
        {icon && (
          <span aria-hidden="true" className="shrink-0 text-muted *:size-4.5">
            {icon}
          </span>
        )}
        <input
          {...props}
          {...fieldAttributes(controlId, { hint, error }, describedBy)}
          className="min-w-0 flex-1 self-stretch bg-transparent text-field text-ink outline-none placeholder:text-muted placeholder:opacity-100"
        />
        {trailing}
      </div>
    </FieldFrame>
  );
}
