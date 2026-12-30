import type { CapacitorConfig } from "@capacitor/cli";

export default {
  appId: "app.sharely.android",
  appName: "Sharely",
  webDir: "dist",
  // The log would repeat what goes over the bridge.
  loggingBehavior: "none",
  // The pages are dark, so the signs of the system on them are light.
  plugins: { SystemBars: { style: "DARK" } },
} satisfies CapacitorConfig;
