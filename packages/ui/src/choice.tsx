import type { ReactNode } from "react";
import { cx } from "./cx.ts";

interface ChoiceProps {
  controlId: string;
  label: string;
  description?: string | undefined;
  /** Puts the control after the text, at the end of the row. */
  controlAtEnd?: boolean;
  className?: string | undefined;
  /** The switch, checkbox or radio button. */
  children: ReactNode;
}

const descriptionIdOf = (controlId: string) => `${controlId}-description`;

export const choiceAttributes = (controlId: string, description: string | undefined) => ({
  id: controlId,
  "aria-describedby": description ? descriptionIdOf(controlId) : undefined,
});

/** A control beside its label. The whole row can be pressed. */
export function Choice({
  controlId,
  label,
  description,
  controlAtEnd = false,
  className,
  children,
}: ChoiceProps) {
  return (
    <div
      className={cx(
        "relative flex min-h-8 items-start gap-3 py-1 has-disabled:opacity-45 pointer-coarse:min-h-11 pointer-coarse:py-2.5",
        controlAtEnd && "flex-row-reverse justify-between",
        className,
      )}
    >
      {children}
      <div className="min-w-0 flex-1">
        <label
          htmlFor={controlId}
          className="block text-body text-ink after:absolute after:inset-0"
        >
          {label}
        </label>
        {description && (
          <p id={descriptionIdOf(controlId)} className="mt-0.5 text-label text-muted">
            {description}
          </p>
        )}
      </div>
    </div>
  );
}
