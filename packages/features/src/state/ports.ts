import type { ClientPorts, NewDevice } from "@sharely/client";
import type {
  AccessPort,
  AppsPort,
  ClipboardPort,
  DatabasePort,
  FileDropPort,
  HotkeyPort,
  LinkTitlePort,
  NotificationPort,
  OpenerPort,
  PlatformCapabilities,
  ScannerPort,
  SelectionPort,
  ShareIntakePort,
  UpdaterPort,
} from "@sharely/platform";
import type { Keyboard } from "../shortcuts/shortcut.ts";

/** Everything the screens need from an app. A port that is null hides what depends on it. */
export interface AppPorts {
  client: ClientPorts;
  /** Not the one of the client: that is emptied when the device leaves the space. */
  preferences: DatabasePort;
  /** `name` is what the system calls this device. The person can change it later. */
  device: NewDevice;
  capabilities: PlatformCapabilities;
  clipboard: ClipboardPort;
  opener: OpenerPort;
  notifications: NotificationPort;
  scanner: ScannerPort | null;
  /** Work in every program of a computer. */
  shortcuts: ShortcutPorts | null;
  shareIntake: ShareIntakePort | null;
  /** Null where the page itself notices dropped files. */
  fileDrops: FileDropPort | null;
  linkTitles: LinkTitlePort | null;
  updater: UpdaterPort | null;
  /** The page of Apple that adds the shortcut. Null where there are none, or none is ready. */
  iphoneShortcutLink: string | null;
  /** Of the system, the most wanted first, such as `navigator.languages`. */
  languages: readonly string[];
}

export interface ShortcutPorts {
  hotkeys: HotkeyPort;
  selection: SelectionPort;
  apps: AppsPort;
  /** Null where the system lets every program press keys. */
  access: AccessPort | null;
  keyboard: Keyboard;
}
