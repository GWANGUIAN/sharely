import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  IconButton,
  KeyCombo,
  RadioGroup,
} from "@sharely/ui";
import { CircleAlert, Plus, X } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useState } from "react";
import { useText } from "../locale.tsx";
import { formatNames } from "../timeline/format.ts";
import {
  isSame,
  keysOf,
  nameOf,
  overlapsOf,
  PAIRS,
  problemText,
  readShortcut,
  type Shortcut,
  type ShortcutAction,
  type Shortcuts,
} from "./shortcut.ts";

export interface ShortcutSettingsProps {
  shortcuts: Shortcuts;
  /** Tries to register everything and changes nothing when another app has one of them. */
  onChange: (next: Shortcuts) => Promise<{ taken: Shortcut } | null>;
  /** Another app had them when Sharely started. */
  inactive: readonly Shortcut[];
  exceptions: readonly string[];
  runningApps: readonly string[];
  onExceptionsChange: (apps: readonly string[]) => void;
}

const CUSTOM = "custom";

export function ShortcutSettings({
  shortcuts,
  onChange,
  inactive,
  exceptions,
  runningApps,
  onExceptionsChange,
}: ShortcutSettingsProps) {
  const text = useText();
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const pair = PAIRS.find(
    (modifiers) =>
      isSame(shortcuts.copy, { modifiers, key: "C" }) &&
      isSame(shortcuts.paste, { modifiers, key: "V" }),
  );
  const [custom, setCustom] = useState(pair === undefined);
  const overlaps = [
    ...new Set([...overlapsOf(shortcuts.copy), ...overlapsOf(shortcuts.paste)]),
  ].filter((app) => !exceptions.includes(app));

  const addable = runningApps.filter((app) => !exceptions.includes(app));

  const apply = async (next: Shortcuts) => {
    const failure = await onChange(next);
    setMessage(
      failure
        ? { error: true, text: text("shortcut.taken", { keys: nameOf(failure.taken) }) }
        : { error: false, text: text("shortcut.changed") },
    );
  };
  const choosePair = (value: string) => {
    setMessage(null);
    setCustom(value === CUSTOM);
    const modifiers = PAIRS.find((option) => option.join("+") === value);
    if (!modifiers) return;
    void apply({ ...shortcuts, copy: { modifiers, key: "C" }, paste: { modifiers, key: "V" } });
  };
  const row = (action: ShortcutAction) => (
    <Recorder
      key={action}
      {...{ action, shortcuts }}
      onRecord={(shortcut) => void apply({ ...shortcuts, [action]: shortcut })}
      onProblem={(problem) => setMessage({ error: true, text: problem })}
    />
  );

  return (
    <div className="flex flex-col gap-5">
      <RadioGroup
        label={text("shortcut.pair")}
        value={custom || !pair ? CUSTOM : pair.join("+")}
        onValueChange={choosePair}
        options={[
          ...PAIRS.map((modifiers) => ({
            value: modifiers.join("+"),
            label: modifiers.join("+"),
            description: text("shortcut.pairExample", {
              copy: nameOf({ modifiers, key: "C" }),
              paste: nameOf({ modifiers, key: "V" }),
            }),
          })),
          { value: CUSTOM, label: text("shortcut.custom") },
        ]}
      />
      <div className="flex flex-col gap-2">
        {(custom || !pair) && (
          <>
            {row("copy")}
            {row("paste")}
          </>
        )}
        {row("panel")}
      </div>
      <p
        role="status"
        className={`text-label empty:hidden ${message?.error ? "text-danger-text" : "text-success-text"}`}
      >
        {message?.text}
      </p>
      {inactive.length > 0 && (
        <Warning>{text("shortcut.inactive", { keys: formatNames(inactive.map(nameOf)) })}</Warning>
      )}
      {overlaps.length > 0 && (
        <Warning>{text("shortcut.overlaps", { apps: formatNames(overlaps) })}</Warning>
      )}
      <section>
        <h3 className="font-semibold text-label">{text("exception.title")}</h3>
        <p className="mt-0.5 text-label text-muted">{text("exception.body")}</p>
        <ul className="my-2">
          {exceptions.length === 0 && (
            <li className="py-2 text-body text-muted">{text("exception.none")}</li>
          )}
          {exceptions.map((app) => (
            <li key={app} className="flex min-h-11 items-center justify-between">
              {app}
              <IconButton
                size="sm"
                label={text("exception.remove", { app })}
                onClick={() => onExceptionsChange(exceptions.filter((other) => other !== app))}
              >
                <X />
              </IconButton>
            </li>
          ))}
        </ul>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" icon={<Plus />}>
              {text("exception.add")}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            {addable.length === 0 && (
              <DropdownMenuItem disabled>{text("shortcut.noApps")}</DropdownMenuItem>
            )}
            {addable.map((app) => (
              <DropdownMenuItem key={app} onSelect={() => onExceptionsChange([...exceptions, app])}>
                {app}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </section>
    </div>
  );
}

function Warning({ children }: { children: ReactNode }) {
  return (
    <p className="flex gap-2 rounded-card bg-warning-soft px-4 py-3 text-label text-warning-text">
      <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      {children}
    </p>
  );
}

interface RecorderProps {
  action: ShortcutAction;
  shortcuts: Shortcuts;
  onRecord: (shortcut: Shortcut) => void;
  onProblem: (text: string) => void;
}

function Recorder({ action, shortcuts, onRecord, onProblem }: RecorderProps) {
  const text = useText();
  const [held, setHeld] = useState<readonly string[] | null>(null);
  const current = shortcuts[action];
  const label = text(`shortcut.${action}`);

  const listen = (event: KeyboardEvent) => {
    if (held === null) return;
    // Tab alone still moves on, so the keyboard never gets stuck here.
    if (event.code === "Tab" && !event.ctrlKey && !event.altKey) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.code === "Escape") return setHeld(null);
    if (event.repeat) return;
    const reading = readShortcut(event);
    if (reading.kind === "partial") return setHeld(reading.modifiers);
    const taken = Object.entries(shortcuts).some(
      ([other, shortcut]) => other !== action && isSame(shortcut, reading.shortcut),
    );
    const problem = reading.kind === "problem" ? reading.problem : taken ? "duplicate" : null;
    if (problem === null) {
      setHeld(null);
      if (!isSame(current, reading.shortcut)) onRecord(reading.shortcut);
      return;
    }
    setHeld([]);
    onProblem(text(problemText[problem], { keys: nameOf(reading.shortcut) }));
  };

  return (
    <button
      type="button"
      onClick={() => setHeld((keys) => (keys === null ? [] : keys))}
      onKeyDown={listen}
      onBlur={() => setHeld(null)}
      className={`focus-ring flex min-h-14 w-full flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-field border bg-field-bg px-4 py-2 text-left hover:border-accent-text ${held === null ? "border-field-line" : "border-accent-text"}`}
    >
      <span className="text-body">{label}</span>
      {held === null ? (
        <KeyCombo keys={keysOf(current)} />
      ) : held.length > 0 ? (
        <KeyCombo keys={held} />
      ) : (
        <span role="status" className="text-accent-text text-label">
          {text("shortcut.press")} {text("shortcut.pressHint")}
        </span>
      )}
    </button>
  );
}
