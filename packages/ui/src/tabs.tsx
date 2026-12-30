import { Tabs as Primitive } from "radix-ui";
import type { ReactNode } from "react";
import { cx } from "./cx.ts";

export interface TabItem {
  value: string;
  label: string;
  content: ReactNode;
}

export interface TabsProps {
  /** Screen reader name of the row of tabs. */
  label: string;
  items: readonly TabItem[];
  value?: string;
  /** Defaults to the first tab. */
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  className?: string;
}

/** Switches between views of one place. To narrow down a list, use `Chip` instead. */
export function Tabs({ label, items, className, ...props }: TabsProps) {
  const initial = props.value === undefined ? (props.defaultValue ?? items[0]?.value) : undefined;
  return (
    <Primitive.Root
      {...props}
      {...(initial === undefined ? {} : { defaultValue: initial })}
      className={className}
    >
      <Primitive.List
        aria-label={label}
        className="flex gap-1 overflow-x-auto border-line border-b"
      >
        {items.map((item) => (
          <Primitive.Trigger
            key={item.value}
            value={item.value}
            className={cx(
              "min-h-11 shrink-0 rounded-t-key border-transparent border-b-2 px-3.5 font-semibold text-label text-muted transition-colors duration-(--motion-fast)",
              "-outline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-focus",
              "forced-colors:not-data-[state=active]:border-[Canvas] data-[state=active]:border-accent-text data-[state=active]:text-accent-text",
            )}
          >
            {item.label}
          </Primitive.Trigger>
        ))}
      </Primitive.List>
      {items.map((item) => (
        <Primitive.Content
          key={item.value}
          value={item.value}
          className="focus-ring rounded-key pt-4 text-body"
        >
          {item.content}
        </Primitive.Content>
      ))}
    </Primitive.Root>
  );
}
