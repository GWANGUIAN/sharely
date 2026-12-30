import { logoPaths } from "@sharely/brand/logo-paths";
import { Slot } from "radix-ui";
import type { ComponentProps } from "react";
import { cx } from "./cx.ts";

const tones = {
  default: "rounded-card border-line bg-card-bg text-ink shadow-card",
  brand:
    "isolate overflow-hidden rounded-brand-card border-transparent bg-linear-to-br from-brand-card-from to-brand-card-to text-on-brand-card shadow-raised",
} as const;

export interface CardProps extends ComponentProps<"div"> {
  /** `brand` is for the one card that connects devices. Use it once per screen. */
  tone?: keyof typeof tones;
  /** Adds hover, press and focus styles. Use with `asChild` and a button or link. */
  interactive?: boolean;
  /** Puts the card styles on the child element instead of a new `div`. */
  asChild?: boolean;
}

export function Card({
  tone = "default",
  interactive = false,
  asChild = false,
  className,
  children,
  ...props
}: CardProps) {
  const Root = asChild ? Slot.Root : "div";
  return (
    <Root
      {...props}
      className={cx(
        "relative block border p-5",
        tones[tone],
        interactive &&
          "focus-ring w-full cursor-pointer text-left transition-colors duration-(--motion-fast) hover:border-accent-text hover:bg-raised active:bg-raised-hover",
        className,
      )}
    >
      {tone === "brand" && !asChild && <LogoShape />}
      {asChild ? <Slot.Slottable>{children}</Slot.Slottable> : children}
    </Root>
  );
}

/** The logo, enlarged and cropped by the corner of the card. */
function LogoShape() {
  return (
    <svg
      viewBox={logoPaths.viewBox}
      aria-hidden="true"
      className="absolute -right-14 -bottom-20 -z-10 size-72 rotate-6 fill-brand-card-shape"
    >
      <path d={logoPaths.body} />
      <path d={logoPaths.overlap} />
    </svg>
  );
}
