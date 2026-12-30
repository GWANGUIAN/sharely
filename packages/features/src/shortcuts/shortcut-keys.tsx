import { KeyCombo } from "@sharely/ui";
import { type Keyboard, keyNames } from "./shortcut.ts";

interface ShortcutKeysProps {
  /** Modifiers and keys as in `Shortcut`. */
  keys: readonly string[];
  keyboard: Keyboard;
}

/** Keys as they look on this keyboard. */
export const ShortcutKeys = ({ keys, keyboard }: ShortcutKeysProps) => (
  <KeyCombo keys={keyNames(keys, keyboard)} hasPlus={keyboard === "pc"} />
);
