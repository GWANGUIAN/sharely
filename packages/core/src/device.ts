export const DEVICE_KINDS = ["windows", "macos", "android", "iphone"] as const;
export type DeviceKind = (typeof DEVICE_KINDS)[number];

export const DEVICE_NAME_LENGTH = 64;

/** What the other devices know about a device. Keys are base64url text. */
export interface Device {
  deviceId: string;
  name: string;
  kind: DeviceKind;
  /** Checks signatures of this device. */
  signKey: string;
  /** Seals the space key for this device. */
  agreeKey: string;
}
