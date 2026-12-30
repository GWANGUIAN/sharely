import type { MessageKey } from "@sharely/i18n";

/** Windows and Linux names. S12 decides how macOS keys are written. */
export type Modifier = "Ctrl" | "Alt" | "Shift";

export interface Shortcut {
  modifiers: readonly Modifier[];
  /** What is printed on the key, for example `C` or `Space`. */
  key: string;
}

export type ShortcutAction = "copy" | "paste" | "panel";
export type Shortcuts = Record<ShortcutAction, Shortcut>;

export const DEFAULT_SHORTCUTS: Shortcuts = {
  copy: { modifiers: ["Ctrl", "Shift"], key: "C" },
  paste: { modifiers: ["Ctrl", "Shift"], key: "V" },
  panel: { modifiers: ["Ctrl", "Shift"], key: "Space" },
};

/** Held for both copy and paste, so one choice changes the pair. */
export const PAIRS: readonly (readonly Modifier[])[] = [
  ["Ctrl", "Shift"],
  ["Alt"],
  ["Ctrl", "Alt"],
];

export const keysOf = ({ modifiers, key }: Shortcut) => [...modifiers, key];
export const nameOf = (shortcut: Shortcut) => keysOf(shortcut).join("+");
export const isSame = (one: Shortcut, other: Shortcut) => nameOf(one) === nameOf(other);

/** The name of the same keys for the system, such as `Ctrl+Shift+KeyC`. */
export function acceleratorOf({ modifiers, key }: Shortcut): string {
  const code = /^[A-Z]$/.test(key) ? `Key${key}` : /^\d$/.test(key) ? `Digit${key}` : key;
  return [...modifiers, code].join("+");
}

export interface KeyPress {
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  /** The place of the key, so the same key works while typing Korean. */
  code: string;
}

export type ShortcutProblem = "needsModifier" | "windowsKey" | "reserved" | "duplicate";

export type ShortcutReading =
  /** Only modifiers are held so far. */
  | { kind: "partial"; modifiers: readonly Modifier[] }
  | { kind: "problem"; problem: ShortcutProblem; shortcut: Shortcut }
  | { kind: "shortcut"; shortcut: Shortcut };

/** Taking these would break nearly every program. */
const BASIC_KEYS = new Set(["A", "C", "F", "P", "S", "V", "X", "Y", "Z"]);

function keyName(code: string): string {
  const letterOrDigit = /^(?:Key|Digit)(.)$/.exec(code);
  return letterOrDigit?.[1] ?? code;
}

export function readShortcut(press: KeyPress): ShortcutReading {
  const modifiers: Modifier[] = [
    ...(press.ctrlKey ? (["Ctrl"] as const) : []),
    ...(press.altKey ? (["Alt"] as const) : []),
    ...(press.shiftKey ? (["Shift"] as const) : []),
  ];
  const shortcut = { modifiers, key: keyName(press.code) };
  if (press.metaKey) return { kind: "problem", problem: "windowsKey", shortcut };
  if (/^(Control|Alt|Shift|Meta)/.test(press.code)) return { kind: "partial", modifiers };
  // Windows keeps F12 for debuggers, whatever is held with it.
  if (press.code === "F12") return { kind: "problem", problem: "reserved", shortcut };
  if (!press.ctrlKey && !press.altKey) {
    return { kind: "problem", problem: "needsModifier", shortcut };
  }
  const plainCtrl = press.ctrlKey && !press.altKey && !press.shiftKey;
  const closesWindow = press.altKey && !press.ctrlKey && ["F4", "Tab"].includes(shortcut.key);
  if ((plainCtrl && BASIC_KEYS.has(shortcut.key)) || closesWindow) {
    return { kind: "problem", problem: "reserved", shortcut };
  }
  return { kind: "shortcut", shortcut };
}

/** Well-known programs that use the same keys. Windows cannot tell us, so this is a fixed list. */
const OVERLAPS: Record<string, readonly string[]> = {
  "Ctrl+Shift+C": ["Chrome", "Edge", "VS Code", "Windows Terminal"],
  "Ctrl+Shift+V": ["Chrome", "Edge", "VS Code", "Windows Terminal"],
  "Alt+V": ["Microsoft Office"],
};

export const overlapsOf = (shortcut: Shortcut): readonly string[] =>
  OVERLAPS[nameOf(shortcut)] ?? [];

export const problemText = {
  needsModifier: "shortcut.needsModifier",
  windowsKey: "shortcut.windowsKey",
  reserved: "shortcut.reserved",
  duplicate: "shortcut.duplicate",
} as const satisfies Record<ShortcutProblem, MessageKey>;
