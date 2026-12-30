import type { ComponentProps } from "react";
import { cx } from "./cx.ts";

/** The quiet dot pattern behind a screen. It fades out downwards so that lists stay calm. */
export function DotBackground({ className, children, ...props }: ComponentProps<"div">) {
  return (
    <div {...props} className={cx("relative isolate bg-bg", className)}>
      <div
        aria-hidden="true"
        className="dot-pattern pointer-events-none absolute inset-0 -z-10 mask-linear-[to_bottom,black,transparent_36rem]"
      />
      {children}
    </div>
  );
}
