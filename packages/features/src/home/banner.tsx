import type { ReactNode } from "react";

export function Banner({ action, children }: { action?: ReactNode; children: ReactNode }) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-3 rounded-card bg-warning-soft px-4 py-2.5 text-label text-warning-text"
    >
      <p className="min-w-40 flex-1">{children}</p>
      {action}
    </div>
  );
}
