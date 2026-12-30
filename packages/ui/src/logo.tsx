import { lockupPaths, logoPaths } from "@sharely/brand/logo-paths";
import { useId } from "react";

export interface LogoProps {
  className?: string;
}

/** The S logo alone. Decorative: use `Logo` where the product has to be named. */
export function LogoMark({ className }: LogoProps) {
  return (
    <svg viewBox={logoPaths.viewBox} aria-hidden="true" className={className}>
      <path d={logoPaths.body} className="fill-logo-body" />
      <path d={logoPaths.overlap} className="fill-logo-overlap" />
    </svg>
  );
}

/** The logo with the product name. Set the height only. The name changes colour with the theme. */
export function Logo({ className }: LogoProps) {
  const gradientId = useId();
  return (
    <svg viewBox={lockupPaths.viewBox} role="img" aria-label="Sharely" className={className}>
      <linearGradient id={gradientId} gradientUnits="userSpaceOnUse" {...lockupPaths.gradient}>
        <stop stopColor="var(--color-logo-title-from)" />
        <stop offset="1" stopColor="var(--color-logo-title-to)" />
      </linearGradient>
      <path d={lockupPaths.body} className="fill-logo-body" />
      <path d={lockupPaths.overlap} className="fill-logo-overlap" />
      <path d={lockupPaths.title} fill={`url(#${gradientId})`} />
    </svg>
  );
}
