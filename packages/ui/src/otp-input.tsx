import { type ClipboardEvent, type SyntheticEvent, useId } from "react";
import { cx } from "./cx.ts";
import { FieldFrame, type FieldProps, fieldAttributes } from "./field.tsx";

export interface OtpInputProps extends FieldProps {
  value: string;
  onValueChange: (value: string) => void;
  /** Called once each time the last digit is filled in. */
  onComplete?: (value: string) => void;
  length?: number;
  disabled?: boolean;
  autoFocus?: boolean;
  className?: string;
}

/**
 * A number code. There is one real input under the drawn cells, so pasting, SMS autofill
 * and screen readers work as in any other field.
 */
export function OtpInput({
  value,
  onValueChange,
  onComplete,
  length = 6,
  disabled,
  autoFocus,
  className,
  ...field
}: OtpInputProps) {
  const controlId = useId();
  const change = (text: string) => {
    const next = text.replace(/\D/g, "").slice(0, length);
    if (next === value) return;
    onValueChange(next);
    if (next.length === length) onComplete?.(next);
  };
  const handlePaste = (event: ClipboardEvent<HTMLInputElement>) => {
    event.preventDefault();
    const digits = event.clipboardData.getData("text").replace(/\D/g, "");
    if (digits) change(digits);
  };
  // The cells cannot show a caret in the middle, so it always stays at the end.
  const keepCaretAtEnd = ({ currentTarget: input }: SyntheticEvent<HTMLInputElement>) => {
    const end = input.value.length;
    if (input.selectionStart === input.selectionEnd && input.selectionEnd !== end) {
      input.setSelectionRange(end, end);
    }
  };
  const active = Math.min(value.length, length - 1);
  return (
    <FieldFrame {...field} controlId={controlId} className={className}>
      <div className={cx("relative flex w-full max-w-84 gap-2", disabled && "opacity-45")}>
        <input
          {...fieldAttributes(controlId, field)}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          value={value}
          disabled={disabled}
          // biome-ignore lint/a11y/noAutofocus: a screen that only asks for the code may start in it.
          autoFocus={autoFocus}
          onChange={(event) => change(event.target.value)}
          onPaste={handlePaste}
          onSelect={keepCaretAtEnd}
          className="peer absolute inset-0 z-10 w-full cursor-text text-field opacity-0"
        />
        {Array.from({ length }, (_, index) => (
          <span
            key={index}
            aria-hidden="true"
            className={cx(
              "grid h-14 min-w-0 flex-1 place-items-center rounded-button border bg-field-bg font-semibold text-ink text-title tabular-nums",
              "transition-colors duration-(--motion-fast)",
              field.error ? "border-danger-text" : "border-field-line",
              index === active && "peer-focus:outline-2 peer-focus:outline-focus",
              length % 2 === 0 && index === length / 2 && "ml-2",
            )}
          >
            {value[index]}
          </span>
        ))}
      </div>
    </FieldFrame>
  );
}
