export type { AppSlots } from "./app/context.ts";
export { SharelyApp, type SharelyAppProps } from "./app/sharely-app.tsx";
export {
  ShortcutHud,
  ShortcutItems,
  type ShortcutOverlayProps,
  ShortcutPreview,
} from "./app/shortcut-overlays.tsx";
export { LocaleProvider, useText } from "./locale.tsx";
export {
  GetApp,
  type GetAppProps,
  InstallGuide,
  type InstallGuideProps,
} from "./pairing/web-visit.tsx";
export {
  acceleratorOf,
  type Keyboard,
  type KeyPress,
  keyNames,
  readShortcut,
  type ShortcutAction,
} from "./shortcuts/shortcut.ts";
export { type AppCore, type AppPhase, openApp } from "./state/app.ts";
/** Only for tests and stories: the screens call it by themselves. */
export { previewOf } from "./state/image-preview.ts";
export {
  type OverlayAction,
  type OverlayState,
  type Overlays,
  parseOverlayAction,
  parseOverlayState,
  watchOverlays,
} from "./state/overlays.ts";
export type { AppPorts, ShortcutPorts } from "./state/ports.ts";
export type { UpdateState, Updates } from "./state/updates.ts";
export { sourceOfFile } from "./state/web-file.ts";
