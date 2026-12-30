import { useText } from "@sharely/features";
import { Switch } from "@sharely/ui";
import { useEffect, useState, useSyncExternalStore } from "react";
import * as z from "zod/mini";
import type { DesktopSettingsStore } from "../desktop-settings.ts";
import { type Native, oneOf, run, system } from "../native/native.ts";

const failureOf = oneOf(["unavailable"], "unavailable");

interface ComputerSettingsProps {
  native: Native;
  settings: DesktopSettingsStore;
}

/** What only an app on a computer has. At the end of the settings. */
export function ComputerSettings({ native, settings }: ComputerSettingsProps) {
  const text = useText();
  const { keepRunning } = useSyncExternalStore(settings.subscribe, settings.get);
  const [autostart, setAutostart] = useState<boolean | null>(null);
  const [hasFailed, setFailed] = useState(false);

  // Asked each time, because the person can also change it in the task manager.
  useEffect(() => {
    let isCurrent = true;
    const request = { ...system({ do: "autostart" }), answer: z.boolean() };
    void native.call(request).then((answer) => {
      if (isCurrent) setAutostart(answer.ok && answer.value.value);
    });
    return () => {
      isCurrent = false;
    };
  }, [native]);

  const changeAutostart = async (on: boolean) => {
    setAutostart(on);
    const changed = await run(native, system({ do: "set-autostart", on }), failureOf);
    setFailed(!changed.ok);
    if (!changed.ok) setAutostart(!on);
  };
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-semibold text-heading">{text("computer.title")}</h2>
      <Switch
        label={text("computer.autostart")}
        description={text("computer.autostartBody")}
        checked={autostart ?? false}
        disabled={autostart === null}
        onCheckedChange={(on) => void changeAutostart(on)}
      />
      <Switch
        label={text("computer.keepRunning")}
        description={text("computer.keepRunningBody")}
        checked={keepRunning}
        onCheckedChange={async (on) => setFailed(!(await settings.change({ keepRunning: on })))}
      />
      <p role="alert" className="text-danger-text text-label empty:hidden">
        {hasFailed && text("settings.notSaved")}
      </p>
    </section>
  );
}
