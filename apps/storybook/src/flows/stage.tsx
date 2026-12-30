import type { Locale } from "@sharely/i18n";
import { Button, Checkbox } from "@sharely/ui";
import { Copy, RotateCcw } from "lucide-react";
import { useState } from "react";
import { demoText } from "./demo-text.ts";
import { DesktopScene } from "./desktop-scene.tsx";
import type { Scene } from "./scenes.ts";
import { useWorld } from "./use-world.ts";
import { createWorld, DEMO_KEY, type DeviceKind, deviceNames } from "./world.ts";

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
  const [store] = useState(() => {
    const created = createWorld({ locale, scene });
    window.sharelyWorld = created;
    return created;
  });
  const [round, setRound] = useState(0);
  const { offline, cameraDenied, locked } = useWorld(store);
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
            {" "}
            <span>
              {demo.key}: <code>{DEMO_KEY}</code>
            </span>
            <Button
              size="sm"
              icon={<Copy />}
              onClick={() => void navigator.clipboard.writeText(DEMO_KEY)}
            >
              {demo.copyKey}
            </Button>
          </>
        )}
        <Checkbox
          label={demo.offline}
          checked={offline}
          onCheckedChange={(on) => store.setOffline(on === true)}
        />
        {scene === "first" ? (
          <>
            {" "}
            <Checkbox
              label={demo.camera}
              checked={cameraDenied}
              onCheckedChange={(on) => store.update({ cameraDenied: on === true })}
            />
            <Button size="sm" onClick={() => store.renew()}>
              {demo.expire}
            </Button>
          </>
        ) : (
          <Checkbox
            label={demo.lock}
            checked={locked}
            onCheckedChange={(on) => store.update({ locked: on === true, notices: [] })}
          />
        )}
        <Button
          size="sm"
          icon={<RotateCcw />}
          onClick={() => {
            store.reset();
            setRound((current) => current + 1);
          }}
        >
          {demo.reset}
        </Button>
      </section>
      <div className="flex flex-wrap items-start justify-center gap-5">
        {desktop && <DesktopScene key={round} {...{ store, locale }} />}
        {devices.map((kind) => (
          <iframe
            key={`${kind}-${round}`}
            title={deviceNames[kind]}
            src={frame(kind)}
            className={
              kind === "windows" || kind === "mac"
                ? "h-180 min-w-90 flex-1 rounded-card border border-line-strong"
                : "h-180 w-90 rounded-dialog border-4 border-line-strong"
            }
          />
        ))}
      </div>
    </main>
  );
}
