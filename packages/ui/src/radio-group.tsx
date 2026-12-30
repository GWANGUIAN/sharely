import { RadioGroup as Primitive } from "radix-ui";
import { useId } from "react";
import { Choice, choiceAttributes } from "./choice.tsx";
import { cx } from "./cx.ts";

export interface RadioOption {
  value: string;
  label: string;
  description?: string;
  disabled?: boolean;
}

export interface RadioGroupProps {
  /** The question that the options answer. */
  label: string;
  options: readonly RadioOption[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  disabled?: boolean;
  name?: string;
  className?: string;
}

export function RadioGroup({ label, options, className, ...props }: RadioGroupProps) {
  const baseId = useId();
  return (
    <Primitive.Root
      {...props}
      aria-labelledby={baseId}
      className={cx("flex flex-col gap-1.5", className)}
    >
      <p id={baseId} className="mb-1 font-semibold text-ink text-label">
        {label}
      </p>
      {options.map(({ value, label: optionLabel, description, disabled = false }) => {
        const controlId = `${baseId}-${value}`;
        return (
          <Choice key={value} {...{ controlId, label: optionLabel, description }}>
            <Primitive.Item
              {...choiceAttributes(controlId, description)}
              value={value}
              disabled={disabled}
              className="focus-ring mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border border-line-strong bg-field transition-colors duration-(--motion-fast) data-[state=checked]:border-accent-text data-[state=checked]:bg-accent"
            >
              <Primitive.Indicator className="size-2 rounded-full bg-on-accent forced-colors:bg-[ButtonText]" />
            </Primitive.Item>
          </Choice>
        );
      })}
    </Primitive.Root>
  );
}
