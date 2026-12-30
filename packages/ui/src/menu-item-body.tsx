import type { ReactNode } from "react";
import { cx } from "./cx.ts";
import { menuItem } from "./menu-styles.ts";

export interface MenuItemProps {
  /** Decorative icon before the label. */
  icon?: ReactNode;
  /** A shortcut or other short text at the end. */
  trailing?: ReactNode;
  tone?: "default" | "danger";
  disabled?: boolean;
  onSelect?: (event: Event) => void;
  children: ReactNode;
}

export const menuItemClass = (tone: MenuItemProps["tone"] = "default") =>
  cx(menuItem, tone === "danger" ? "text-danger-text" : "text-ink");

export function MenuItemBody({
  icon,
  trailing,
  children,
}: Pick<MenuItemProps, "icon" | "trailing" | "children">) {
  return (
    <>
      {icon && (
        <span aria-hidden="true" className="shrink-0 *:size-4.5">
          {icon}
        </span>
      )}
      <span className="min-w-0 flex-1">{children}</span>
      {trailing}
    </>
  );
}
