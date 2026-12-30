import type { AvatarProps } from "@sharely/ui";
import type { DeviceKind } from "./world.ts";

export const pictureOf: Record<DeviceKind, AvatarProps["device"]> = {
  windows: "desktop",
  mac: "laptop",
  galaxy: "phone",
  iphone: "phone",
};
export const isPhone = (kind: DeviceKind) => kind === "galaxy" || kind === "iphone";
export const qrValue = (code: string) => `https://app.sharely.stream/pair#prototype-${code}`;
