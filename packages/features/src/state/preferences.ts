import type { Observable } from "@sharely/client";
import { createObservable } from "@sharely/client";
import type { DatabasePort } from "@sharely/platform";
import * as z from "zod/mini";
import { defaultShortcuts, type Keyboard, type Shortcuts } from "../shortcuts/shortcut.ts";

const flag = (fallback: boolean) => z.catch(z.boolean(), fallback);
const names = z.catch(z.readonly(z.array(z.string())), []);
const shortcut = z.object({
  modifiers: z.readonly(z.array(z.enum(["Ctrl", "Alt", "Shift", "Meta"]))),
  key: z.string().check(z.minLength(1)),
});

// Each part falls back by itself, so that one damaged value does not reset the others.
const preferences = z.object({
  /** Null follows the system. */
  locale: z.catch(z.nullable(z.enum(["ko", "en"])), null),
  /** Copies received text right away. */
  autoCopy: flag(false),
  /** Sends every text that is copied anywhere. */
  autoShare: flag(false),
  /** Shows content in notifications. */
  preview: flag(false),
  /** Asks the page for its title when this device sends a link. */
  linkTitles: flag(true),
  /** Null until the person has changed one. Which ones apply then depends on the keyboard. */
  shortcuts: z.catch(
    z.nullable(z.object({ copy: shortcut, paste: shortcut, panel: shortcut })),
    null,
  ),
  /** Shows what the paste shortcut is about to paste for as long as it is held. */
  pastePreview: flag(true),
  /** Apps that keep their own shortcuts. */
  exceptions: names,
  /** Apps where the person has heard that the shortcuts are the same. */
  overlapsShown: names,
  hasPracticed: flag(false),
  /** The person has decided about the permission of the system, or put it off. */
  hasSeenAccess: flag(false),
});

type SavedPreferences = z.infer<typeof preferences>;
export type Preferences = Omit<SavedPreferences, "shortcuts"> & { shortcuts: Shortcuts };

export interface PreferenceStore extends Observable<Preferences> {
  /** Changes at once, and goes back when it cannot be saved. Returns whether it was saved. */
  change(changes: Partial<Preferences>): Promise<boolean>;
}

const KEY = "preferences";

function parse(bytes: Uint8Array | null): SavedPreferences {
  if (!bytes) return preferences.parse({});
  try {
    return preferences.parse(JSON.parse(new TextDecoder().decode(bytes)));
  } catch {
    return preferences.parse({}); // Not JSON or not an object: nothing in it can be used.
  }
}

/** Works without its storage too. Then changes are refused, and the defaults apply. */
export async function openPreferences(
  database: DatabasePort,
  keyboard: Keyboard,
): Promise<PreferenceStore> {
  const found = await database.get(KEY);
  const read = parse(found.ok ? found.value : null);
  let saved: Preferences = { ...read, shortcuts: read.shortcuts ?? defaultShortcuts(keyboard) };
  let lastWrite: Promise<unknown> = Promise.resolve();
  const current = createObservable(saved);

  const save = async (changes: Partial<Preferences>): Promise<boolean> => {
    const next = { ...saved, ...changes };
    const value = new TextEncoder().encode(JSON.stringify(next));
    const written = await database.write([{ type: "put", key: KEY, value }]);
    if (written.ok) saved = next;
    else {
      const undone = Object.keys(changes).map((key) => [key, Reflect.get(saved, key)]);
      current.set({ ...current.get(), ...Object.fromEntries(undone) });
    }
    return written.ok;
  };
  return {
    get: current.get,
    subscribe: current.subscribe,
    change(changes) {
      current.set({ ...current.get(), ...changes });
      const write = lastWrite.then(() => save(changes));
      lastWrite = write;
      return write;
    },
  };
}
