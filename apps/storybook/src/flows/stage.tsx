import type { DeviceKind } from "@sharely/core";
import type { Locale } from "@sharely/i18n";
import { FAKE_REGISTRATION_KEY } from "@sharely/testing";
import { Button, Checkbox, Spinner } from "@sharely/ui";
import { Copy, RotateCcw } from "lucide-react";
import { useState } from "react";
import { deviceNames, isPhone } from "./demo-device.ts";
import { demoText } from "./demo-text.ts";
import type { DemoWorld } from "./demo-world.ts";
import { DesktopScene } from "./desktop-scene.tsx";
import { membersOf } from "./device-app.tsx";
import type { Scene } from "./scenes.ts";
import { useNewWorld, useValue } from "./use-demo-world.ts";

export interface StageProps {
  devices: readonly DeviceKind[];
  scene?: Scene;
  /** Adds a pretend desktop where the shortcuts work. */
  desktop?: boolean;
  locale: Locale;
  theme: string;
}

/** Two devices side by side. Each is a frame of its own, so its screen width is the real one. */
export function Stage({ devices, scene = "first", desktop = false, locale, theme }: StageProps) {
  const demo = demoText(locale);
  const [round, setRound] = useState(0);
  const world = useNewWorld({ locale, scene, members: membersOf(scene) }, round);
  const frame = (kind: DeviceKind) =>
    `iframe.html?id=flows-device--device&viewMode=story&args=kind:${kind}&globals=theme:${theme};locale:${locale}`;

  return (
    <main className="flex min-h-screen flex-col gap-5 bg-bg p-5">
      <section
        aria-label={demo.stage}
        className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-card border border-coral-text border-dashed px-4 py-2.5 text-label"
      >
        {scene === "first" && (
          <>
            <span>
              {demo.key}: <code>{FAKE_REGISTRATION_KEY}</code>
            </span>
            <Button
              size="sm"
              icon={<Copy />}
              onClick={() => void navigator.clipboard.writeText(FAKE_REGISTRATION_KEY)}
            >
              {demo.copyKey}
            </Button>
          </>
        )}
        {world && <Controls {...{ world, devices, scene, demo }} />}
        <Button size="sm" icon={<RotateCcw />} onClick={() => setRound((current) => current + 1)}>
          {demo.reset}
        </Button>
      </section>
      <div className="flex flex-wrap items-start justify-center gap-5">
        {desktop && (world ? <DesktopScene {...{ world, locale }} /> : <Spinner />)}
        {devices.map((kind) => (
          <iframe
            key={`${kind}-${round}`}
            title={deviceNames[kind]}
            src={frame(kind)}
            className={
              isPhone(kind)
                ? "h-180 w-90 rounded-dialog border-4 border-line-strong"
                : "h-180 min-w-90 flex-1 rounded-card border border-line-strong"
            }
          />
        ))}
      </div>
    </main>
  );
}

interface ControlsProps {
  world: DemoWorld;
  devices: readonly DeviceKind[];
  scene: Scene;
  demo: ReturnType<typeof demoText>;
}

function Controls({ world, devices, scene, demo }: ControlsProps) {
  const isOffline = useValue(world.isOffline);
  const isLocked = useValue(world.isLocked);
  const [isCameraDenied, setCameraDenied] = useState(false);
  const phones = devices.filter(isPhone).map(world.deviceOf);
  return (
    <>
      <Checkbox
        label={demo.offline}
        checked={isOffline}
        onCheckedChange={(on) => world.setOffline(on === true)}
      />
      {scene === "first" ? (
        <Checkbox
          label={demo.camera}
          checked={isCameraDenied}
          onCheckedChange={(on) => {
            setCameraDenied(on === true);
            for (const { camera } of phones) camera.deny(on === true);
          }}
        />
      ) : (
        <Checkbox
          label={demo.lock}
          checked={isLocked}
          onCheckedChange={(on) => {
            for (const { lifecycle } of phones) lifecycle.emit(on === true ? "paused" : "resumed");
            world.isLocked.set(on === true);
          }}
        />
      )}
      {devices.map((kind) => (
        <Opened key={kind} device={world.deviceOf(kind)} {...{ demo }} />
      ))}
    </>
  );
}

function Opened({
  device,
  demo,
}: {
  device: ReturnType<DemoWorld["deviceOf"]>;
  demo: ControlsProps["demo"];
}) {
  const target = useValue(device.opened);
  return (
    target !== null && (
      <p role="status" className="text-coral-text">
        {demo.fileOpened}: {target}
      </p>
    )
  );
}
