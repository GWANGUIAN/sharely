import {
  type HudMessage,
  keysOf,
  LocaleProvider,
  overlapsOf,
  QuickPanel,
  readShortcut,
  ShareHud,
  type ShortcutAction,
  shortcutName,
  staysLonger,
} from "@sharely/features";
import type { Locale } from "@sharely/i18n";
import { Checkbox, KeyCombo, RadioGroup, Textarea } from "@sharely/ui";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { DemoButton } from "./demo-button.tsx";
import { demoText } from "./demo-text.ts";
import { useNow, useWorld } from "./use-world.ts";
import type { WorldStore } from "./world.ts";
import { entriesFor } from "./world-items.ts";

const apps = [
  { name: "Notepad" },
  { name: "Chrome" },
  { name: "1Password", secret: true },
  { name: "Task Manager", elevated: true },
] as const;
type App = { name: string; secret?: boolean; elevated?: boolean };

const HUD_MS = { short: 1500, long: 8000 };

/** Any other program with Sharely working in the background. S05 checks what Windows allows. */
export function DesktopScene({ store, locale }: { store: WorldStore; locale: Locale }) {
  const demo = demoText(locale);
  const world = useWorld(store);
  const now = useNow();
  const { shortcuts, exceptions } = world;
  const [appName, setAppName] = useState<string>("Notepad");
  const [selected, setSelected] = useState(true);
  const [hud, setHud] = useState<{ message: HudMessage; id: number } | null>(null);
  const [passed, setPassed] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [document, setDocument] = useState("");
  const area = useRef<HTMLElement>(null);
  const app: App = apps.find(({ name }) => name === appName) ?? apps[0];
  const pasteable = entriesFor(world, "windows").filter(
    ({ kind, mine, delivery }) =>
      (kind === "text" || kind === "link") && (mine || delivery.state === "received"),
  );
  const show = (message: HudMessage) => setHud((last) => ({ message, id: (last?.id ?? 0) + 1 }));

  const others = world.members.filter(({ kind }) => kind !== "windows");
  const send = (): HudMessage => {
    const body = app.secret ? "correct horse battery staple" : demo.document;
    store.send(
      "windows",
      { body },
      others.map(({ kind }) => kind),
    );
    if (world.offline) return { kind: "offline" };
    const overlap =
      overlapsOf(shortcuts.copy).includes(app.name) && !world.overlapsShown.includes(app.name);
    if (overlap) store.update({ overlapsShown: [...world.overlapsShown, app.name] });
    return {
      kind: "sent",
      devices: others.map(({ name }) => name),
      overlap: overlap ? app.name : undefined,
    };
  };
  const paste = (id: string | undefined) => {
    const entry = pasteable.find((other) => other.id === id);
    if (!entry) return show({ kind: "nothingToPaste" });
    setDocument((text) => (text ? `${text}\n${entry.body}` : entry.body));
    show({ kind: "pasted" });
  };
  const run = (action: ShortcutAction) => {
    setPassed(null);
    if (exceptions.includes(app.name)) {
      setPassed(demo.passed.replace("{app}", app.name));
      return;
    }
    if (app.elevated) return show({ kind: "elevated" });
    if (action === "panel") return setPanelOpen(true);
    if (action === "paste") return paste(pasteable[0]?.id);
    if (!selected) return show({ kind: "nothing" });
    show(app.secret ? { kind: "protected" } : send());
  };
  const listen = (event: KeyboardEvent) => {
    const reading = readShortcut(event);
    if (reading.kind !== "shortcut") return;
    const pressed = shortcutName(reading.shortcut);
    for (const action of ["copy", "paste", "panel"] as const) {
      if (shortcutName(shortcuts[action]) !== pressed) continue;
      event.preventDefault();
      run(action);
    }
  };
  const closePanel = () => {
    setPanelOpen(false);
    area.current?.focus();
  };

  return (
    <LocaleProvider locale={locale}>
      <section
        ref={area}
        aria-label={demo.desktop}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: takes the focus so that real keys work here.
        tabIndex={0}
        onKeyDown={listen}
        className="focus-ring relative flex min-h-180 min-w-90 flex-1 flex-col gap-4 rounded-card border border-line-strong bg-raised p-5 pb-50"
      >
        <p className="text-coral-text text-label">
          {demo.desktop}. {demo.keysHint}
        </p>
        <RadioGroup
          label={demo.app}
          value={appName}
          onValueChange={setAppName}
          options={apps.map(({ name }) => ({ value: name, label: name }))}
          className="flex-row! flex-wrap gap-x-5!"
        />
        <div className="rounded-field border border-line bg-surface p-4">
          <p className="text-body">
            {selected ? (
              <mark className="bg-accent text-on-accent">
                {app.secret ? demo.password : demo.document}
              </mark>
            ) : app.secret ? (
              demo.password
            ) : (
              demo.document
            )}
          </p>
          <Checkbox
            label={demo.selection}
            checked={selected}
            onCheckedChange={(on) => setSelected(on === true)}
            className="mt-3"
          />
        </div>
        <div className="flex flex-col items-start gap-2.5">
          {(["copy", "paste", "panel"] as const).map((action) => (
            <span key={action} className="flex flex-wrap items-center gap-3">
              <DemoButton onClick={() => run(action)}>{demo[action]}</DemoButton>
              <KeyCombo keys={keysOf(shortcuts[action])} />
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
        {panelOpen && (
          <div className="absolute top-40 left-10 z-10 max-w-[calc(100%-40px)]">
            <QuickPanel
              entries={pasteable}
              now={now}
              onPick={(id) => {
                paste(id);
                closePanel();
              }}
              onClose={closePanel}
            />
          </div>
        )}
        {hud && (
          <HudCorner key={hud.id} long={staysLonger(hud.message)} onEnd={() => setHud(null)}>
            <ShareHud
              message={hud.message}
              onSendOnce={() => show(send())}
              onYield={(name) => {
                store.update({ exceptions: [...exceptions, name] });
                show({ kind: "yielded", app: name });
              }}
            />
          </HudCorner>
        )}
      </section>
    </LocaleProvider>
  );
}

interface HudCornerProps {
  long: boolean;
  onEnd: () => void;
  children: React.ReactNode;
}

/** Goes away by itself, but not while the pointer or the focus is on it. */
function HudCorner({ long, onEnd, children }: HudCornerProps) {
  const [held, setHeld] = useState(false);
  const end = useRef(onEnd);
  useEffect(() => {
    if (held) return;
    const timer = setTimeout(() => end.current(), long ? HUD_MS.long : HUD_MS.short);
    return () => clearTimeout(timer);
  }, [held, long]);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: only keeps the message on the screen.
    <div
      className="absolute right-4 bottom-4"
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      {children}
    </div>
  );
}
