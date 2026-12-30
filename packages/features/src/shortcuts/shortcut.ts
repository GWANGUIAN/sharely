import type { MessageKey, Translate } from "@sharely/i18n";

/** What is printed on the keys, and what the system keeps for itself. */
export type Keyboard = "pc" | "mac";

/** As in `KeyboardEvent`. `Meta` is ⌘ on a Mac, and the Windows key otherwise. */
export type Modifier = "Ctrl" | "Alt" | "Shift" | "Meta";

export interface Shortcut {
  modifiers: readonly Modifier[];
  /** What is printed on the key, for example `C` or `Space`. */
  key: string;
}

export type ShortcutAction = "copy" | "paste" | "panel";
export type Shortcuts = Record<ShortcutAction, Shortcut>;

const DEFAULT_MODIFIERS: Record<Keyboard, readonly Modifier[]> = {
  pc: ["Ctrl", "Shift"],
  mac: ["Shift", "Meta"],
};

export function defaultShortcuts(keyboard: Keyboard): Shortcuts {
  const modifiers = DEFAULT_MODIFIERS[keyboard];
  return {
    copy: { modifiers, key: "C" },
    paste: { modifiers, key: "V" },
    panel: { modifiers, key: "Space" },
  };
}

/** Held for both copy and paste, so one choice changes the pair. */
export const PAIRS: Record<Keyboard, readonly (readonly Modifier[])[]> = {
  pc: [["Ctrl", "Shift"], ["Alt"], ["Ctrl", "Alt"]],
  mac: [
    ["Shift", "Meta"],
    ["Ctrl", "Alt"],
    ["Ctrl", "Meta"],
  ],
};

const MAC_NAMES: Record<string, string> = {
  Ctrl: "⌃",
  Alt: "⌥",
  Shift: "⇧",
  Meta: "⌘",
  Enter: "↩",
  Tab: "⇥",
  Backspace: "⌫",
  Delete: "⌦",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
};

/** As they are printed on the keys, one for each. */
export function keyNames(keys: readonly string[], keyboard: Keyboard): readonly string[] {
  return keyboard === "mac" ? keys.map((key) => MAC_NAMES[key] ?? key) : keys;
}

/** The names in one word. Macs write them without anything in between. */
export const joinKeys = (keys: readonly string[], keyboard: Keyboard) =>
  keyNames(keys, keyboard).join(keyboard === "mac" ? "" : "+");

export const keysOf = ({ modifiers, key }: Shortcut) => [...modifiers, key];
export const nameOf = (shortcut: Shortcut, keyboard: Keyboard) =>
  joinKeys(keysOf(shortcut), keyboard);
export const isSame = (one: Shortcut, other: Shortcut) =>
  acceleratorOf(one) === acceleratorOf(other);

/** The copy key of every program. */
export const copyKeys = (keyboard: Keyboard) =>
  joinKeys([keyboard === "mac" ? "Meta" : "Ctrl", "C"], keyboard);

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

function keyName(code: string): string {
  const letterOrDigit = /^(?:Key|Digit)(.)$/.exec(code);
  return letterOrDigit?.[1] ?? code;
}

export function readShortcut(press: KeyPress, keyboard: Keyboard): ShortcutReading {
  const modifiers: Modifier[] = [
    ...(press.ctrlKey ? (["Ctrl"] as const) : []),
    ...(press.altKey ? (["Alt"] as const) : []),
    ...(press.shiftKey ? (["Shift"] as const) : []),
    ...(press.metaKey && keyboard === "mac" ? (["Meta"] as const) : []),
  ];
  const shortcut = { modifiers, key: keyName(press.code) };
  if (press.metaKey && keyboard === "pc") {
    return { kind: "problem", problem: "windowsKey", shortcut };
  }
  if (/^(Control|Alt|Shift|Meta)/.test(press.code)) return { kind: "partial", modifiers };
  const problem = problemOf(shortcut, keyboard);
  return problem ? { kind: "problem", problem, shortcut } : { kind: "shortcut", shortcut };
}

function problemOf(shortcut: Shortcut, keyboard: Keyboard): ShortcutProblem | null {
  const { modifiers, key } = shortcut;
  // Windows keeps F12 for debuggers, whatever is held with it.
  if (keyboard === "pc" && key === "F12") return "reserved";
  // With Option alone, the keys of a Mac write other characters.
  const [one, other] = keyboard === "pc" ? ["Ctrl", "Alt"] : ["Ctrl", "Meta"];
  if (!modifiers.some((held) => held === one || held === other)) return "needsModifier";
  return RESERVED[keyboard][modifiers.join("+")]?.includes(key) ? "reserved" : null;
}

/** By what is held. Taking these would break nearly every program, or the system has them. */
const RESERVED: Record<Keyboard, Record<string, readonly string[]>> = {
  pc: {
    Ctrl: [..."ACFPSVXYZ"],
    Alt: ["F4", "Tab"],
  },
  mac: {
    Meta: [..."ACFHMNOPQSTVWXZ", "Space", "Tab", "Comma", "Backquote"],
    "Shift+Meta": [..."345QZ", "Tab", "Backquote"],
    "Alt+Meta": ["Escape", "H", "Space"],
    "Ctrl+Meta": ["F", "Q", "Space"],
    // Moves in text and between desktops, and stops programs in a terminal.
    Ctrl: [..."ACDEKRZ", "Space", "Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"],
  },
};

/** Well-known programs that use the same keys. The system cannot tell us, so this is a fixed list. */
const OVERLAPS: Record<string, readonly string[]> = {
  "Ctrl+Shift+KeyC": ["Chrome", "Edge", "VS Code", "Windows Terminal"],
  "Ctrl+Shift+KeyV": ["Chrome", "Edge", "VS Code", "Windows Terminal"],
  "Alt+KeyV": ["Microsoft Office"],
  "Shift+Meta+KeyC": ["Safari", "Chrome", "Edge", "VS Code", "Notes", "Terminal", "Finder"],
  "Shift+Meta+KeyV": ["Chrome", "Edge", "VS Code", "Terminal"],
};

export const overlapsOf = (shortcut: Shortcut): readonly string[] =>
  OVERLAPS[acceleratorOf(shortcut)] ?? [];

/** Apps of the system have a name in every language. The list above has the English one. */
const APP_NAMES: Record<string, "app.notes" | "app.terminal"> = {
  Notes: "app.notes",
  Terminal: "app.terminal",
};

export const appName = (app: string, text: Translate) => {
  const key = APP_NAMES[app];
  return key ? text(key) : app;
};

export const problemText = {
  pc: {
    needsModifier: "shortcut.needsModifier",
    windowsKey: "shortcut.windowsKey",
    reserved: "shortcut.reserved",
    duplicate: "shortcut.duplicate",
  },
  mac: {
    needsModifier: "shortcut.needsModifierMac",
    windowsKey: "shortcut.windowsKey",
    reserved: "shortcut.reservedMac",
    duplicate: "shortcut.duplicate",
  },
} as const satisfies Record<Keyboard, Record<ShortcutProblem, MessageKey>>;
