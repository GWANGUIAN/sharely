/** What the running platform can do. Screens branch on this instead of the OS name. */
export interface PlatformCapabilities {
  globalHotkeys: boolean;
  autoShareOnCopy: boolean;
  backgroundClipboardWrite: boolean;
  receiveFromShareSheet: boolean;
  push: "fcm" | "web-push" | "none";
}
