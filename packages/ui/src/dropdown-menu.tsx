import { DropdownMenu as Primitive } from "radix-ui";
import type { ReactNode } from "react";
import { cx } from "./cx.ts";
import { MenuItemBody, type MenuItemProps, menuItemClass } from "./menu-item-body.tsx";
import { floatingPanel } from "./menu-styles.ts";

export const DropdownMenu = Primitive.Root;
export const DropdownMenuTrigger = Primitive.Trigger;

export interface DropdownMenuContentProps {
  className?: string;
  children: ReactNode;
}

export function DropdownMenuContent({ className, children }: DropdownMenuContentProps) {
  return (
    <Primitive.Portal>
      <Primitive.Content
        align="end"
        sideOffset={6}
        collisionPadding={8}
        className={cx(floatingPanel, "min-w-48 max-w-80", className)}
      >
        {children}
      </Primitive.Content>
    </Primitive.Portal>
  );
}

export function DropdownMenuItem({ icon, trailing, tone, children, ...props }: MenuItemProps) {
  return (
    <Primitive.Item {...props} className={menuItemClass(tone)}>
      <MenuItemBody {...{ icon, trailing }}>{children}</MenuItemBody>
    </Primitive.Item>
  );
}

export function DropdownMenuSeparator() {
  return <Primitive.Separator className="my-1.5 h-px bg-line forced-colors:bg-[CanvasText]" />;
}
