import type { ReactNode } from "react";
import { Button, type ButtonProps } from "./button.tsx";
import { cx } from "./cx.ts";

export interface IconButtonProps extends Omit<ButtonProps, "children" | "icon" | "aria-label"> {
  /** Screen reader name. Wrap the button in a `Tooltip` to show it to everyone. */
  label: string;
  children: ReactNode;
}

const sizes = { sm: "w-8 pointer-coarse:w-11", md: "w-10 pointer-coarse:w-11", lg: "w-13" };

export function IconButton({
  label,
  variant = "ghost",
  size = "md",
  className,
  children,
  ...props
}: IconButtonProps) {
  return (
    <Button
      {...props}
      {...{ variant, size }}
      aria-label={label}
      className={cx("shrink-0 px-0!", sizes[size], className)}
    >
      <span aria-hidden="true" className="block *:size-5">
        {children}
      </span>
    </Button>
  );
}
