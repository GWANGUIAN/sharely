import type { ReactNode } from "react";

/** Stands in for something that happens outside the app. The dashes set it apart from the product. */
export function DemoButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="focus-ring min-h-11 rounded-button border border-coral-text border-dashed bg-coral-soft px-4 py-2 text-coral-text text-label"
    >
      {children}
    </button>
  );
}
