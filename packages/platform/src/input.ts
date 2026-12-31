import type { Result } from "@sharely/core";
import type { ClipboardContent, ClipboardSnapshot } from "./clipboard.ts";

export type Unsubscribe = () => void;

export type HotkeyError =
  /** Another app or the system uses it already. */
  "taken" | "unsupported";

export type HotkeyArrow = "left" | "right";

/** What happens between the press of a shortcut and its release. */
export interface HotkeyHold {
  /** The app in front does not get these keys meanwhile. A key that is held comes again. */
  onArrow(arrow: HotkeyArrow): void;
  /** Once for each press. `isSameApp`: no other app has come to the front since then. */
  onRelease(isSameApp: boolean): void;
}

/** `accelerator` names physical keys, such as `Ctrl+Shift+KeyC`. */
export interface HotkeyPort {
  /** With `hold`, the shortcut goes on until its last key is released. */
  register(
    accelerator: string,
    onPress: () => void,
    hold?: HotkeyHold,
  ): Promise<Result<Unsubscribe, HotkeyError>>;
  /** While one of these apps is in front, it gets the keys instead. Replaces the earlier list. */
  yieldTo(apps: readonly string[]): void;
}

export type SelectionError =
  /** Nothing is selected. Never replaced by older clipboard content. */
  | "empty"
  | "denied"
  | "timeout"
  /** The person has not allowed yet that Sharely presses keys in other apps. */
  | "not-allowed"
  /** The person has turned off that Sharely reads the clipboard. */
  | "clipboard-blocked";

export interface SelectionPort {
  /** Reads what is selected in the app in front, and leaves the system clipboard as it was. */
  read(): Promise<Result<ClipboardSnapshot, SelectionError>>;
  /** Puts content where the cursor of the app in front is. Leaves the system clipboard as it was. */
  replace(content: ClipboardContent): Promise<Result<void, Exclude<SelectionError, "empty">>>;
}

export interface FrontApp {
  /** As people know it, for example `Chrome`. */
  name: string;
  /** Runs as administrator, so that it does not take keys from Sharely. */
  isElevated: boolean;
}

/** Where the settings of the system have the permission. macOS has moved and renamed it. */
export type AccessList = "accessibility" | "device-control" | "protection-override";

export interface Access {
  isGranted: boolean;
  list: AccessList;
}

/** The permission of the system to press keys in other apps. */
export interface AccessPort {
  /** Changes at any time. */
  read(): Promise<Access>;
  /** Shows the question of the system. The answer comes much later, if at all. */
  request(): Promise<void>;
  /** The permission is there after `request`. */
  onGranted(listener: () => void): Unsubscribe;
  openClipboardSettings(): Promise<void>;
}

/** The other programs on a computer. */
export interface AppsPort {
  inFront(): Promise<FrontApp | null>;
  /** Names of programs with a window. */
  running(): Promise<readonly string[]>;
}

export type SharedIntake =
  { kind: "text"; text: string } | { kind: "files"; files: readonly FileSource[] };

/** Content that other apps hand over, from a share sheet for example. */
export interface ShareIntakePort {
  onShare(listener: (intake: SharedIntake) => void): Unsubscribe;
}

export type FileDropEvent =
  /** Files are held over the window. */
  { kind: "over" } | { kind: "left" } | { kind: "dropped"; files: readonly FileSource[] };

/** Files dropped on the window, where the system tells more about them than a web page does. */
export interface FileDropPort {
  subscribe(listener: (event: FileDropEvent) => void): Unsubscribe;
}

export type ScanError = "cancelled" | "denied" | "unsupported";

export interface ScannerPort {
  /** Text of the first QR code in view. Turns the camera off when `signal` aborts. */
  scan(signal: AbortSignal): Promise<Result<string, ScanError>>;
}

/** A file that can be read in parts, so that a large one never has to fit in memory. */
export interface FileSource {
  name: string;
  mime: string;
  size: number;
  /** Tells whether the file is still the one that was picked. Null when the system does not say. */
  modifiedAt: number | null;
  /** Opens the same file again after a restart. Null when the system does not allow that. */
  ref: string | null;
  read(offset: number, length: number): Promise<Result<Uint8Array<ArrayBuffer>, FileError>>;
}

export type FileError = "missing" | "denied" | "full";

export interface FileSink {
  /** Continues this file after a restart. Once finished, `open` reads it. */
  readonly ref: string;
  /** Parts come in any order. What was written must still be there after a restart. */
  write(offset: number, bytes: Uint8Array<ArrayBuffer>): Promise<Result<void, FileError>>;
  /** Makes the finished file visible to the person. */
  finish(): Promise<Result<void, FileError>>;
  discard(): Promise<void>;
}

export interface FilePort {
  pick(): Promise<readonly FileSource[]>;
  /** `missing` when the file was moved or deleted. */
  open(ref: string): Promise<Result<FileSource, FileError>>;
  /** Takes a free name when there is a file with this one. `name` comes from another device. */
  create(file: { name: string; mime: string; size: number }): Promise<Result<FileSink, FileError>>;
  /** `missing` when the unfinished file is gone, or was finished already. */
  resume(ref: string): Promise<Result<FileSink, FileError>>;
}
