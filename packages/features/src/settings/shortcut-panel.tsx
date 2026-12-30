import { useEffect, useState } from "react";
import { useValue } from "../hooks.ts";
import { ShortcutSettings } from "../shortcuts/shortcut-settings.tsx";
import type { Preferences } from "../state/preferences.ts";
import type { ShortcutRunner } from "../state/shortcuts.ts";

interface ShortcutPanelProps {
  runner: ShortcutRunner;
  preferences: Preferences;
}

export function ShortcutPanel({ runner, preferences }: ShortcutPanelProps) {
  const inactive = useValue(runner.taken);
  const [runningApps, setRunningApps] = useState<readonly string[]>([]);
  useEffect(() => {
    let isOpen = true;
    void runner.runningApps().then((apps) => isOpen && setRunningApps(apps));
    return () => {
      isOpen = false;
    };
  }, [runner]);
  return (
    <ShortcutSettings
      shortcuts={preferences.shortcuts}
      onChange={(next) => runner.change(next)}
      inactive={inactive}
      exceptions={preferences.exceptions}
      runningApps={runningApps}
      onExceptionsChange={(apps) => void runner.setExceptions(apps)}
    />
  );
}
