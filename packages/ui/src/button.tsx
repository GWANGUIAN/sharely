import type { ComponentProps, MouseEvent, ReactNode } from "react";
import { cx } from "./cx.ts";
import { Spinner } from "./spinner.tsx";

const variants = {
  primary:
    "border-transparent bg-accent text-on-accent shadow-button hover:bg-accent-hover active:bg-accent-press active:shadow-none",
  secondary:
    "border-line-strong bg-raised text-ink hover:bg-raised-hover active:bg-surface active:shadow-none",
  ghost: "border-transparent text-accent-text hover:bg-raised-hover active:bg-raised",
  danger:
    "border-transparent bg-danger text-on-danger shadow-button hover:bg-danger-hover active:bg-danger-press active:shadow-none",
} as const;

/** Touch screens get at least 44px whatever the size. */
const sizes = {
  sm: "min-h-8 gap-1.5 px-3 py-1 text-label pointer-coarse:min-h-11",
  md: "min-h-10 gap-2 px-4 py-2 text-label pointer-coarse:min-h-11",
  lg: "min-h-13 gap-2.5 px-6 py-3 text-body",
} as const;

export interface ButtonProps extends Omit<ComponentProps<"button">, "aria-disabled" | "aria-busy"> {
  variant?: keyof typeof variants;
  size?: keyof typeof sizes;
  /** Shown before the label. Decorative: the label must say everything. */
  icon?: ReactNode;
  /** Keeps the size and focus of the button but ignores presses. */
  loading?: boolean;
}

type Look = Pick<ButtonProps, "variant" | "size" | "className">;

const lookOf = (
  variant: keyof typeof variants = "secondary",
  size: keyof typeof sizes = "md",
  className?: string,
) =>
  cx(
    "focus-ring relative inline-flex select-none items-center justify-center rounded-button border text-center font-semibold",
    "transition-colors duration-(--motion-fast) disabled:pointer-events-none disabled:opacity-45 aria-disabled:cursor-progress",
    variants[variant],
    sizes[size],
    className,
  );

/** Goes to another place, but looks like a button. */
export function ButtonLink({ variant, size, className, ...props }: ComponentProps<"a"> & Look) {
  return <a {...props} className={lookOf(variant, size, className)} />;
}

export function Button({
  variant,
  size,
  icon,
  loading = false,
  type = "button",
  className,
  onClick,
  children,
  ...props
}: ButtonProps) {
  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    // `disabled` would drop the focus, so a loading button is only marked as disabled.
    if (loading) event.preventDefault();
    else onClick?.(event);
  };
  return (
    <button
      {...props}
      type={type}
      aria-disabled={loading || undefined}
      aria-busy={loading || undefined}
      onClick={handleClick}
      className={lookOf(variant, size, className)}
    >
      {icon && (
        <span aria-hidden="true" className={cx("shrink-0 *:size-4.5", loading && "opacity-0")}>
          {icon}
        </span>
      )}
      <span className={cx(loading && "opacity-0")}>{children}</span>
      {loading && (
        <span className="absolute inset-0 grid place-items-center">
          <Spinner />
        </span>
      )}
    </button>
  );
}
