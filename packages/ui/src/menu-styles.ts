/** Shared by everything that floats next to its trigger. */
export const floatingPanel =
  "z-50 rounded-button border border-line bg-raised p-1.5 text-ink shadow-raised outline-none data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in motion-safe:data-[state=open]:animate-rise-in";

/** Radix moves the focus with the pointer, so one highlighted style covers both. */
export const menuItem =
  "flex min-h-10 cursor-default select-none items-center gap-3 rounded-key px-3 py-2 text-label -outline-offset-1 data-disabled:opacity-45 data-highlighted:outline-1 data-highlighted:outline-focus data-highlighted:bg-raised-hover pointer-coarse:min-h-11";
