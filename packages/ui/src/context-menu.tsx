import { ContextMenu as Primitive } from "radix-ui";
import type { ReactNode } from "react";
import { cx } from "./cx.ts";
import { MenuItemBody, type MenuItemProps, menuItemClass } from "./menu-item-body.tsx";
import { floatingPanel } from "./menu-styles.ts";

/** Opens with a right click, a long press or the menu key. Offer the same actions elsewhere too. */
export const ContextMenu = Primitive.Root;
export const ContextMenuTrigger = Primitive.Trigger;

export interface ContextMenuContentProps {
  className?: string;
  children: ReactNode;
}

export function ContextMenuContent({ className, children }: ContextMenuContentProps) {
  return (
    <Primitive.Portal>
      <Primitive.Content
        collisionPadding={8}
        className={cx(floatingPanel, "min-w-48 max-w-80", className)}
      >
        {children}
      </Primitive.Content>
    </Primitive.Portal>
  );
}

export function ContextMenuItem({ icon, trailing, tone, children, ...props }: MenuItemProps) {
  return (
    <Primitive.Item {...props} className={menuItemClass(tone)}>
      <MenuItemBody {...{ icon, trailing }}>{children}</MenuItemBody>
    </Primitive.Item>
  );
}

export function ContextMenuSeparator() {
  return <Primitive.Separator className="my-1.5 h-px bg-line forced-colors:bg-[CanvasText]" />;
}
