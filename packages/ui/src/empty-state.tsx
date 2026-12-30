import type { ReactNode } from "react";
import { cx } from "./cx.ts";

export interface EmptyStateProps {
  /** A Lucide icon or an illustration. Decorative. */
  image?: ReactNode;
  title: string;
  description?: string;
  /** What to do next. Every empty screen should offer something. */
  action?: ReactNode;
  headingLevel?: "h2" | "h3";
  className?: string;
}

export function EmptyState({
  image,
  title,
  description,
  action,
  headingLevel: Heading = "h2",
  className,
}: EmptyStateProps) {
  return (
    <div className={cx("mx-auto flex max-w-90 flex-col items-center py-10 text-center", className)}>
      {image && (
        <div aria-hidden="true" className="mb-5 text-accent-text *:[svg]:size-10">
          {image}
        </div>
      )}
      <Heading className="font-semibold text-heading text-ink">{title}</Heading>
      {description && <p className="mt-1.5 text-body text-muted">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
