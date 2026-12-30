import { CircleAlert } from "lucide-react";
import { type ComponentProps, type ReactNode, useId } from "react";
import { cx } from "./cx.ts";

export interface InputProps extends Omit<ComponentProps<"input">, "aria-invalid" | "size"> {
  label: string;
  /** Keeps the label for screen readers only, for example in a search field. */
  hideLabel?: boolean;
  hint?: string;
  /** What went wrong and what to do about it. Replaces the hint. */
  error?: string | undefined;
  /** Decorative icon at the start of the field. */
  icon?: ReactNode;
  /** A button or short text at the end of the field. */
  trailing?: ReactNode;
}

export function Input({
  label,
  hideLabel = false,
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
  const inputId = id ?? generatedId;
  const messageId = `${inputId}-message`;
  const message = error ?? hint;
  return (
    <div className={cx("flex flex-col gap-2", className)}>
      <label
        htmlFor={inputId}
        className={cx("font-semibold text-ink text-label", hideLabel && "sr-only")}
      >
        {label}
      </label>
      <div
        className={cx(
          "flex min-h-12 items-center gap-2.5 rounded-field border bg-field-bg px-4 transition-colors duration-(--motion-fast)",
          "outline-2 outline-transparent has-[input:focus-visible]:outline-focus has-[input:disabled]:opacity-45",
          error ? "border-danger-text" : "border-field-line hover:border-accent-text",
        )}
      >
        {icon && (
          <span aria-hidden="true" className="shrink-0 text-muted *:size-4.5">
            {icon}
          </span>
        )}
        <input
          {...props}
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={cx(describedBy, message && messageId) || undefined}
          className="min-w-0 flex-1 self-stretch bg-transparent text-field text-ink outline-none placeholder:text-muted placeholder:opacity-100"
        />
        {trailing}
      </div>
      {/* Always present so that screen readers announce an error that appears later. */}
      <p
        id={messageId}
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
