import type { DeviceView } from "@sharely/client";
import type { AvatarProps } from "@sharely/ui";

export const devicePictures = {
  windows: "desktop",
  macos: "laptop",
  android: "phone",
  iphone: "phone",
} as const satisfies Record<DeviceView["kind"], AvatarProps["device"]>;
