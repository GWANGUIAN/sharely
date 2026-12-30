import { createObservable, type Observable } from "@sharely/client";
import type { DatabasePort } from "@sharely/platform";
import * as z from "zod/mini";

const settings = z.object({
  /** Closing the window leaves the app in the tray. */
  keepRunning: z.catch(z.boolean(), true),
  /** The person has heard about that. */
  toldAboutTray: z.catch(z.boolean(), false),
});
export type DesktopSettings = z.infer<typeof settings>;
const DEFAULTS = settings.parse({});
const KEY = "desktop";

export interface DesktopSettingsStore extends Observable<DesktopSettings> {
  /** Returns whether it was saved. Otherwise everything stays as it was. */
  change(changes: Partial<DesktopSettings>): Promise<boolean>;
}

function parse(bytes: Uint8Array): DesktopSettings {
  try {
    return settings.parse(JSON.parse(new TextDecoder().decode(bytes)));
  } catch {
    return DEFAULTS; // Not JSON or not an object: nothing in it can be used.
  }
}

/** Next to the preferences of the shared screens, which know nothing of a tray. */
export async function openDesktopSettings(database: DatabasePort): Promise<DesktopSettingsStore> {
  const found = await database.get(KEY);
  const current = createObservable(found.ok && found.value ? parse(found.value) : DEFAULTS);
  return {
    get: current.get,
    subscribe: current.subscribe,
    async change(changes) {
      const next = { ...current.get(), ...changes };
      const value = new TextEncoder().encode(JSON.stringify(next));
      const written = await database.write([{ type: "put", key: KEY, value }]);
      if (written.ok) current.set({ ...current.get(), ...changes });
      return written.ok;
    },
  };
}
