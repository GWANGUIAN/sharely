import type { DeviceKind } from "@sharely/core";
import {
  type AppSlots,
  acceleratorOf,
  InstallGuide,
  LocaleProvider,
  readShortcut,
  SharelyApp,
} from "@sharely/features";
import type { Locale } from "@sharely/i18n";
import { Spinner } from "@sharely/ui";
import { Minus, Square, X } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { DemoButton } from "./demo-button.tsx";
import { isPhone } from "./demo-device.ts";
import { demoText } from "./demo-text.ts";
import type { DemoWorld, RunningDevice } from "./demo-world.ts";
import { LockScreen } from "./lock-screen.tsx";
import type { Scene } from "./scenes.ts";
import { sharedWorld, useNewWorld, useValue } from "./use-demo-world.ts";

export interface DeviceAppProps {
  kind: DeviceKind;
  locale: Locale;
  /** Already in the space when the device is opened alone. */
  firstDevice?: DeviceKind;
  scene?: Scene;
  /** Of a real relay on this computer. Without it, the relay is in memory. */
  relayPort?: number;
}

/** One whole device, in the frame of a stage or alone. */
export function DeviceApp(props: DeviceAppProps) {
  const [shared] = useState(sharedWorld);
  return shared ? <InStage {...props} shared={shared} /> : <Alone {...props} />;
}

type Shared = NonNullable<ReturnType<typeof sharedWorld>>;

function InStage({ shared, ...props }: DeviceAppProps & { shared: Shared }) {
  const world = useValue(shared);
  return <Device {...props} world={world} />;
}

function Alone({ scene = "first", firstDevice, relayPort, ...props }: DeviceAppProps) {
  const members = membersOf(scene, firstDevice);
  const world = useNewWorld({ locale: props.locale, scene, members, relayPort });
  return <Device {...props} world={world} />;
}

/** Every scene with items has the same three devices. */
export function membersOf(scene: Scene, firstDevice?: DeviceKind): readonly DeviceKind[] {
  if (scene !== "first") return ["windows", "macos", "android"];
  return firstDevice ? [firstDevice] : [];
}

function Device({ kind, locale, world }: DeviceAppProps & { world: DemoWorld | null }) {
  const [device, setDevice] = useState<RunningDevice | null>(null);
  useEffect(() => {
    let isCurrent = true;
    void world?.start(kind).then((started) => isCurrent && setDevice(started));
    return () => {
      isCurrent = false;
      setDevice(null);
    };
  }, [world, kind]);
  if (!world || !device) {
    return (
      <main className="grid min-h-dvh place-items-center">
        <p role="status" className="flex items-center gap-3 text-label text-muted">
          <Spinner />
          {demoText(locale).preparing}
        </p>
      </main>
    );
  }
  return <Running {...{ device, world, locale }} />;
}

interface RunningProps {
  device: RunningDevice;
  world: DemoWorld;
  locale: Locale;
}

function Running({ device, world, locale }: RunningProps) {
  const demo = demoText(locale);
  const { kind, app } = device;
  const [isInstalled, setInstalled] = useState(kind !== "iphone");
  const isLocked = useValue(world.isLocked);
  useHotkeys(device);
  const slots = useMemo<AppSlots>(
    () =>
      isPhone(kind)
        ? { viewfinder: <Camera {...{ device, world }} /> }
        : { titleBar: <WindowBar /> },
    [kind, device, world],
  );

  if (!isInstalled) {
    return (
      <LocaleProvider locale={locale}>
        <InstallGuide browser="page-menu" isInvited={false} onCopyAddress={() => undefined} />
        <div className="flex justify-center pb-8">
          <DemoButton onClick={() => setInstalled(true)}>{demo.install}</DemoButton>
        </div>
      </LocaleProvider>
    );
  }
  if (isLocked && isPhone(kind)) return <LockScreen {...{ device, world, demo }} />;
  return <SharelyApp app={app} slots={slots} />;
}

/** The system reports the shortcuts in every program. Here only while this window has the focus. */
function useHotkeys({ hotkeys, lifecycle, apps, ports }: RunningDevice) {
  const keyboard = ports.shortcuts?.keyboard ?? "pc";
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      const reading = readShortcut(event, keyboard);
      if (reading.kind !== "shortcut") return;
      if (hotkeys.press(acceleratorOf(reading.shortcut))) event.preventDefault();
    };
    const comeToFront = () => {
      apps.front = null;
      lifecycle.emit("resumed");
    };
    window.addEventListener("keydown", press);
    window.addEventListener("focus", comeToFront);
    return () => {
      window.removeEventListener("keydown", press);
      window.removeEventListener("focus", comeToFront);
    };
  }, [hotkeys, lifecycle, apps, keyboard]);
}

/** S05 decides how the real title bar works. */
function WindowBar() {
  return (
    <div
      aria-hidden="true"
      className="flex h-10 items-center justify-end gap-5 border-line border-b bg-surface px-4 text-muted *:size-4"
    >
      <Minus />
      <Square />
      <X />
    </div>
  );
}

/** Points at the other device, if that one shows a code. */
function Camera({ device, world }: Omit<RunningProps, "locale">): ReactNode {
  const demo = demoText(useValue(device.app.locale));
  const [isMissing, setMissing] = useState(false);
  const look = async () => {
    const code = await world.codeInView();
    setMissing(code === null);
    if (code) device.camera.see(code.link);
  };
  return (
    <div className="flex flex-col items-center gap-4 px-6 text-center">
      <DemoButton onClick={() => void look()}>{demo.scan}</DemoButton>
      <p role="status" className="text-coral-text text-label empty:hidden">
        {isMissing && demo.noQr}
      </p>
    </div>
  );
}
