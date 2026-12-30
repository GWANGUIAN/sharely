import { Check, ChevronDown } from "lucide-react";
import { Select as Primitive } from "radix-ui";
import { useId } from "react";
import { cx } from "./cx.ts";
import { FieldFrame, type FieldProps, fieldAttributes, fieldEdge } from "./field.tsx";
import { floatingPanel, menuItem } from "./menu-styles.ts";

export interface SelectOption {
  /** Must not be empty: Radix uses an empty value for "nothing selected". */
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends FieldProps {
  options: readonly SelectOption[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  name?: string;
  className?: string;
}

export function Select({
  label,
  hideLabel,
  hint,
  error,
  options,
  placeholder,
  className,
  ...props
}: SelectProps) {
  const controlId = useId();
  return (
    <FieldFrame {...{ label, hideLabel, hint, error, controlId, className }}>
      <Primitive.Root {...props}>
        <Primitive.Trigger
          {...fieldAttributes(controlId, { hint, error })}
          className={cx(
            "flex min-h-12 w-full items-center justify-between gap-3 rounded-field border bg-field-bg px-4 py-2 text-left text-field text-ink transition-colors duration-(--motion-fast)",
            "focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-45 data-placeholder:text-muted",
            fieldEdge(error),
          )}
        >
          <Primitive.Value placeholder={placeholder} />
          <Primitive.Icon className="shrink-0 text-muted">
            <ChevronDown className="size-4.5" />
          </Primitive.Icon>
        </Primitive.Trigger>
        <Primitive.Portal>
          <Primitive.Content
            aria-label={label}
            position="popper"
            sideOffset={6}
            className={cx(
              floatingPanel,
              "max-h-(--radix-select-content-available-height) w-(--radix-select-trigger-width) overflow-hidden",
            )}
          >
            <Primitive.Viewport>
              {options.map((option) => (
                <Primitive.Item
                  key={option.value}
                  value={option.value}
                  disabled={option.disabled ?? false}
                  className={cx(menuItem, "justify-between text-ink")}
                >
                  <Primitive.ItemText>{option.label}</Primitive.ItemText>
                  <Primitive.ItemIndicator className="shrink-0 text-accent-text">
                    <Check className="size-4.5" />
                  </Primitive.ItemIndicator>
                </Primitive.Item>
              ))}
            </Primitive.Viewport>
          </Primitive.Content>
        </Primitive.Portal>
      </Primitive.Root>
    </FieldFrame>
  );
}
