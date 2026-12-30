import { logoPaths } from "@sharely/brand/logo-paths";

export interface LogoMarkProps {
  className?: string;
}

/** The S logo in its own colours. Decorative: put the product name next to it as text. */
export function LogoMark({ className }: LogoMarkProps) {
  return (
    <svg viewBox={logoPaths.viewBox} aria-hidden="true" className={className}>
      <path d={logoPaths.body} className="fill-logo-body" />
      <path d={logoPaths.overlap} className="fill-logo-overlap" />
    </svg>
  );
}
