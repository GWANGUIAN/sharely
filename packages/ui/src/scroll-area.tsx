import { ScrollArea as Primitive } from "radix-ui";
import type { ReactNode } from "react";
import { cx } from "./cx.ts";

export interface ScrollAreaProps {
  /** Screen reader name of the area. It takes focus so that arrow keys can scroll it. */
  label: string;
  /** Must limit the height or width. */
  className?: string;
  children: ReactNode;
}

const scrollbar =
  "flex touch-none select-none p-0.5 transition-colors duration-(--motion-fast) hover:bg-raised";
const thumb = "relative flex-1 rounded-full bg-line-strong forced-colors:bg-[ButtonText]";

export function ScrollArea({ label, className, children }: ScrollAreaProps) {
  return (
    <Primitive.Root className={cx("flex flex-col overflow-hidden", className)}>
      <Primitive.Viewport
        role="region"
        aria-label={label}
        tabIndex={0}
        className="min-h-0 w-full flex-1 rounded-key -outline-offset-2 focus-visible:outline-2 focus-visible:outline-focus"
      >
        {children}
      </Primitive.Viewport>
      <Primitive.Scrollbar orientation="vertical" className={cx(scrollbar, "w-2.5")}>
        <Primitive.Thumb className={thumb} />
      </Primitive.Scrollbar>
      <Primitive.Scrollbar orientation="horizontal" className={cx(scrollbar, "h-2.5 flex-col")}>
        <Primitive.Thumb className={thumb} />
      </Primitive.Scrollbar>
    </Primitive.Root>
  );
}
