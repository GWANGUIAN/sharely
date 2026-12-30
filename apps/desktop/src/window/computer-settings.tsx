import { useText } from "@sharely/features";
import { Switch } from "@sharely/ui";
import { useEffect, useState, useSyncExternalStore } from "react";
import * as z from "zod/mini";
import type { DesktopSettingsStore } from "../desktop-settings.ts";
import { type Native, oneOf, run, system } from "../native/native.ts";
import type { System } from "../ports.ts";

const failureOf = oneOf(["unavailable"], "unavailable");

interface ComputerSettingsProps {
  native: Native;
  settings: DesktopSettingsStore;
  system: System;
  /** Null where a system has no Dock. */
  wasInDock: boolean | null;
}

/** What only an app on a computer has. At the end of the settings. */
export function ComputerSettings({
  native,
  settings,
  system: os,
  wasInDock,
}: ComputerSettingsProps) {
  const text = useText();
  const { keepRunning } = useSyncExternalStore(settings.subscribe, settings.get);
  const [autostart, setAutostart] = useState<boolean | null>(null);
  const [isInDock, setInDock] = useState(wasInDock);
  const [hasFailed, setFailed] = useState(false);
  const isMac = os === "macos";

  // Asked each time, because the person can also change it in the settings of the system.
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
  const changeDock = async (on: boolean) => {
    setInDock(on);
    const changed = await run(native, system({ do: "set-in-dock", on }), failureOf);
    setFailed(!changed.ok);
    if (!changed.ok) setInDock(!on);
  };
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-semibold text-heading">
        {text(isMac ? "computer.titleMac" : "computer.title")}
      </h2>
      <Switch
        label={text(isMac ? "computer.autostartMac" : "computer.autostart")}
        description={text(isMac ? "computer.autostartBodyMac" : "computer.autostartBody")}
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
      {isInDock !== null && (
        <Switch
          label={text("computer.dock")}
          description={text("computer.dockBody")}
          checked={isInDock}
          onCheckedChange={(on) => void changeDock(on)}
        />
      )}
      <p role="alert" className="text-danger-text text-label empty:hidden">
        {hasFailed && text("settings.notSaved")}
      </p>
    </section>
  );
}
