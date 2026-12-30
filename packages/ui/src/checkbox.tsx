import { Check, Minus } from "lucide-react";
import { Checkbox as Primitive } from "radix-ui";
import { useId } from "react";
import { Choice, choiceAttributes } from "./choice.tsx";

export interface CheckboxProps {
  label: string;
  description?: string;
  /** `"indeterminate"` when only some of a group are selected. */
  checked?: boolean | "indeterminate";
  defaultChecked?: boolean | "indeterminate";
  onCheckedChange?: (checked: boolean | "indeterminate") => void;
  disabled?: boolean;
  name?: string;
  className?: string;
}

export function Checkbox({ label, description, className, ...props }: CheckboxProps) {
  const controlId = useId();
  return (
    <Choice {...{ controlId, label, description, className }}>
      <Primitive.Root
        {...props}
        {...choiceAttributes(controlId, description)}
        className="group focus-ring mt-0.5 grid size-5 shrink-0 place-items-center rounded-key border border-line-strong bg-field text-on-accent transition-colors duration-(--motion-fast) data-[state=checked]:border-accent-text data-[state=indeterminate]:border-accent-text data-[state=checked]:bg-accent data-[state=indeterminate]:bg-accent"
      >
        <Primitive.Indicator>
          <Check className="size-4 stroke-3 group-data-[state=indeterminate]:hidden" />
          <Minus className="hidden size-4 stroke-3 group-data-[state=indeterminate]:block" />
        </Primitive.Indicator>
      </Primitive.Root>
    </Choice>
  );
}
