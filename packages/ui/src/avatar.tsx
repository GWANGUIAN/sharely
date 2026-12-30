import { Laptop, Monitor, Smartphone, Tablet } from "lucide-react";
import { cx } from "./cx.ts";

const icons = { desktop: Monitor, laptop: Laptop, phone: Smartphone, tablet: Tablet } as const;
const sizes = { sm: "size-8 *:[svg]:size-4", md: "size-11 *:[svg]:size-5" } as const;

export interface AvatarProps {
  device: keyof typeof icons;
  /** Adds a dot: filled when online, a ring when offline. */
  status?: "online" | "offline";
  /** Needed when no text next to the icon names the device and its status. */
  label?: string;
  size?: keyof typeof sizes;
  className?: string;
}

/** The picture of a device. */
export function Avatar({ device, status, label, size = "md", className }: AvatarProps) {
  const Icon = icons[device];
  return (
    <span
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
      className={cx(
        "relative inline-grid shrink-0 place-items-center rounded-full",
        status === "offline"
          ? "border border-line bg-raised text-muted"
          : "bg-accent-soft text-accent-text",
        sizes[size],
        className,
      )}
    >
      <Icon aria-hidden="true" />
      {status && (
        <span
          className={cx(
            "absolute right-0 bottom-0 size-3 rounded-full border-2",
            status === "online"
              ? "border-surface bg-success-text forced-colors:bg-[Highlight]"
              : "border-muted bg-surface",
          )}
        />
      )}
    </span>
  );
}
