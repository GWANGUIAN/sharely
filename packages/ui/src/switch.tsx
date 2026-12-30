import { Switch as Primitive } from "radix-ui";
import { useId } from "react";
import { Choice, choiceAttributes } from "./choice.tsx";

export interface SwitchProps {
  label: string;
  description?: string;
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
}

/** Turns a setting on or off at once. Use `Checkbox` when a form is saved later. */
export function Switch({ label, description, className, ...props }: SwitchProps) {
  const controlId = useId();
  return (
    <Choice {...{ controlId, label, description, className }} controlAtEnd>
      <Primitive.Root
        {...props}
        {...choiceAttributes(controlId, description)}
        className="focus-ring h-6 w-11 shrink-0 rounded-full border border-line-strong bg-field transition-colors duration-(--motion-fast) data-[state=checked]:border-accent-text data-[state=checked]:bg-accent"
      >
        <Primitive.Thumb className="block size-4 translate-x-1 rounded-full bg-line-strong transition-transform duration-(--motion-fast) data-[state=checked]:translate-x-5.5 data-[state=checked]:bg-on-accent motion-reduce:transition-none forced-colors:bg-[ButtonText]!" />
      </Primitive.Root>
    </Choice>
  );
}
