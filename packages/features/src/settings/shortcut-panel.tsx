import { useEffect, useState } from "react";
import { useValue } from "../hooks.ts";
import { AccessCard } from "../shortcuts/access-card.tsx";
import { ShortcutSettings } from "../shortcuts/shortcut-settings.tsx";
import type { Preferences } from "../state/preferences.ts";
import type { ShortcutRunner } from "../state/shortcuts.ts";

interface ShortcutPanelProps {
  runner: ShortcutRunner;
  preferences: Preferences;
}

export function ShortcutPanel({ runner, preferences }: ShortcutPanelProps) {
  const inactive = useValue(runner.taken);
  const access = useValue(runner.access);
  const { keyboard } = runner;
  const [runningApps, setRunningApps] = useState<readonly string[]>([]);
  useEffect(() => {
    let isOpen = true;
    void runner.readAccess();
    void runner.runningApps().then((apps) => isOpen && setRunningApps(apps));
    return () => {
      isOpen = false;
    };
  }, [runner]);
  return (
    <>
      {access && !access.isGranted && (
        <AccessCard
          {...{ keyboard, list: access.list }}
          onRequest={() => void runner.requestAccess()}
        />
      )}
      <ShortcutSettings
        shortcuts={preferences.shortcuts}
        keyboard={keyboard}
        onChange={(next) => runner.change(next)}
        inactive={inactive}
        exceptions={preferences.exceptions}
        runningApps={runningApps}
        onExceptionsChange={(apps) => void runner.setExceptions(apps)}
      />
    </>
  );
}
