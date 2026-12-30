import type { CapacitorConfig } from "@capacitor/cli";

export default {
  appId: "app.sharely.android",
  appName: "Sharely",
  webDir: "dist",
  // The log would repeat what goes over the bridge.
  loggingBehavior: "none",
} satisfies CapacitorConfig;
