import { Popover as Primitive } from "radix-ui";
import type { ReactNode } from "react";
import { cx } from "./cx.ts";
import { floatingPanel } from "./menu-styles.ts";

export const Popover = Primitive.Root;
export const PopoverTrigger = Primitive.Trigger;
export const PopoverClose = Primitive.Close;

export interface PopoverContentProps {
  /** Screen reader name of the panel. */
  label: string;
  align?: "start" | "center" | "end";
  className?: string;
  children: ReactNode;
}

export function PopoverContent({
  label,
  align = "center",
  className,
  children,
}: PopoverContentProps) {
  return (
    <Primitive.Portal>
      <Primitive.Content
        aria-label={label}
        align={align}
        sideOffset={6}
        collisionPadding={8}
        className={cx(floatingPanel, "w-72 p-4 text-body", className)}
      >
        {children}
      </Primitive.Content>
    </Primitive.Portal>
  );
}
