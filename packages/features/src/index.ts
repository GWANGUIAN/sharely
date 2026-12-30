export type { AppSlots } from "./app/context.ts";
export { SharelyApp, type SharelyAppProps } from "./app/sharely-app.tsx";
export {
  ShortcutHud,
  ShortcutItems,
  type ShortcutOverlayProps,
} from "./app/shortcut-overlays.tsx";
export { LocaleProvider } from "./locale.tsx";
export { GetApp, type GetAppProps, InstallGuide } from "./pairing/web-visit.tsx";
export {
  acceleratorOf,
  type KeyPress,
  readShortcut,
  type ShortcutAction,
} from "./shortcuts/shortcut.ts";
export { type AppCore, type AppPhase, openApp } from "./state/app.ts";
/** Only for tests and stories: the screens call it by themselves. */
export { previewOf } from "./state/image-preview.ts";
export type { AppPorts, ShortcutPorts } from "./state/ports.ts";
export { sourceOfFile } from "./state/web-file.ts";
