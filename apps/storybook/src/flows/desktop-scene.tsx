import { err, ok } from "@sharely/core";
import {
  acceleratorOf,
  keyNames,
  readShortcut,
  type ShortcutAction,
  ShortcutHud,
  ShortcutItems,
  ShortcutPreview,
  watchOverlays,
} from "@sharely/features";
import type { Locale } from "@sharely/i18n";
import { Checkbox, KeyCombo, RadioGroup, Spinner, Textarea } from "@sharely/ui";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { DemoButton } from "./demo-button.tsx";
import { demoText } from "./demo-text.ts";
import type { DemoWorld, RunningDevice } from "./demo-world.ts";
import { useValue } from "./use-demo-world.ts";

interface DemoApp {
  name: string;
  isSecret?: boolean;
  isElevated?: boolean;
}
const NOTEPAD: DemoApp = { name: "Notepad" };
const APPS: readonly DemoApp[] = [
  NOTEPAD,
  { name: "Chrome" },
  { name: "1Password", isSecret: true },
  { name: "Task Manager", isElevated: true },
];

export interface DesktopSceneProps {
  world: DemoWorld;
  locale: Locale;
}

/** Any other program, with Sharely working in the background. S05 checks what Windows allows. */
export function DesktopScene({ world, locale }: DesktopSceneProps) {
  const [device, setDevice] = useState<RunningDevice | null>(null);
  useEffect(() => {
    let isCurrent = true;
    void world.start("windows").then((started) => isCurrent && setDevice(started));
    return () => {
      isCurrent = false;
    };
  }, [world]);
  return device ? <Desktop {...{ device, locale }} /> : <Spinner />;
}

function Desktop({ device, locale }: { device: RunningDevice; locale: Locale }) {
  const demo = demoText(locale);
  const { app, apps, hotkeys, lifecycle, selection } = device;
  const { shortcuts } = useValue(app.preferences);
  const keyboard = device.ports.shortcuts?.keyboard ?? "pc";
  const overlays = useMemo(() => watchOverlays(app), [app]);
  const overlay = useValue(overlays.state);
  const inserted = useValue(device.inserted);
  const [front, setFront] = useState(NOTEPAD);
  const [isSelected, setSelected] = useState(true);
  const [passed, setPassed] = useState<string | null>(null);
  const [document, setDocument] = useState("");
  const area = useRef<HTMLElement>(null);

  useEffect(() => {
    if (inserted) setDocument((text) => (text ? `${text}\n${inserted.text}` : inserted.text));
  }, [inserted]);

  const held = useRef<ReturnType<typeof hotkeys.hold>>(null);
  const press = (accelerator: string) => {
    // The Sharely window is behind this one now.
    lifecycle.emit("paused");
    apps.front = { name: front.name, isElevated: front.isElevated ?? false };
    const text = front.isSecret ? "correct horse battery staple" : demo.document;
    const content = { kind: "text", text } as const;
    const isProtected = front.isSecret ?? false;
    selection.select(isSelected ? ok({ content, isProtected }) : err("empty"));
    const keys = hotkeys.hold(accelerator);
    setPassed(keys ? null : demo.passed.replace("{app}", front.name));
    return keys;
  };
  const release = () => {
    held.current?.release();
    held.current = null;
  };
  const listen = (event: KeyboardEvent) => {
    if (held.current) {
      event.preventDefault();
      if (event.code === "ArrowLeft") held.current.arrow("left");
      if (event.code === "ArrowRight") held.current.arrow("right");
      return;
    }
    const reading = readShortcut(event, keyboard);
    if (reading.kind !== "shortcut") return;
    const accelerator = acceleratorOf(reading.shortcut);
    const actions: readonly ShortcutAction[] = ["copy", "paste", "panel"];
    if (!actions.some((action) => acceleratorOf(shortcuts[action]) === accelerator)) return;
    held.current = press(accelerator);
    if (held.current) event.preventDefault();
  };
  const shown = front.isSecret ? demo.password : demo.document;

  return (
    <section
      ref={area}
      aria-label={demo.desktop}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: takes the focus so that real keys work here.
      tabIndex={0}
      onKeyDown={listen}
      onKeyUp={({ code }) => {
        if (!code.startsWith("Arrow")) release();
      }}
      onBlur={release}
      className="focus-ring relative flex min-h-180 min-w-90 flex-1 flex-col gap-4 rounded-card border border-line-strong bg-raised p-5 pb-50"
    >
      <p className="text-coral-text text-label">
        {demo.desktop}. {demo.keysHint}
      </p>
      <RadioGroup
        label={demo.app}
        value={front.name}
        onValueChange={(name) => setFront(APPS.find((other) => other.name === name) ?? NOTEPAD)}
        options={APPS.map(({ name }) => ({ value: name, label: name }))}
        className="flex-row! flex-wrap gap-x-5!"
      />
      <div className="rounded-field border border-line bg-surface p-4">
        <p className="text-body">
          {isSelected ? <mark className="bg-accent text-on-accent">{shown}</mark> : shown}
        </p>
        <Checkbox
          label={demo.selection}
          checked={isSelected}
          onCheckedChange={(on) => setSelected(on === true)}
          className="mt-3"
        />
      </div>
      <div className="flex flex-col items-start gap-2.5">
        {(["copy", "paste", "panel"] as const).map((action) => (
          <span key={action} className="flex flex-wrap items-center gap-3">
            <DemoButton onClick={() => press(acceleratorOf(shortcuts[action]))?.release()}>
              {demo[action]}
            </DemoButton>
            <KeyCombo
              keys={keyNames([...shortcuts[action].modifiers, shortcuts[action].key], keyboard)}
              hasPlus={keyboard === "pc"}
            />
          </span>
        ))}
      </div>
      <p role="status" className="text-coral-text text-label empty:hidden">
        {passed}
      </p>
      <Textarea
        label={demo.target}
        value={document}
        onChange={(event) => setDocument(event.target.value)}
      />
      <div className="absolute top-40 left-10 z-10 max-w-[calc(100%-40px)]">
        <ShortcutItems state={overlay} onAction={overlays.act} />
      </div>
      <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center p-4">
        <ShortcutPreview state={overlay} />
      </div>
      <div className="absolute right-4 bottom-4">
        <ShortcutHud state={overlay} onAction={overlays.act} />
      </div>
    </section>
  );
}
