import type { Translate } from "@sharely/i18n";
import { Button, Input, Logo } from "@sharely/ui";
import { ArrowRight, CircleAlert, ScanLine } from "lucide-react";
import { type FormEvent, useState } from "react";
import { useText } from "../locale.tsx";
import { isValid, type StartNotice, type StartProblem, type ValidEntry } from "../state/start.ts";
import { readStartEntry, type StartEntry } from "./start-entry.ts";

export interface StartScreenProps {
  /** Shows scanning first. Leave out on devices without a scanner. */
  onScan?: (() => void) | undefined;
  /** Gets a complete code or key of any kind. */
  onEnter: (entry: ValidEntry) => void;
  isBusy: boolean;
  /** Why the last code or key did not work. */
  problem: StartProblem | null;
  /** Why an earlier connection ended. */
  notice: StartNotice | null;
  /** Starts in the field, for people who chose the code over the camera. */
  focusEntry?: boolean;
}

function explain(text: Translate, entry: StartEntry): string | undefined {
  switch (entry.kind) {
    case "empty":
      return text("start.empty");
    case "code-length":
      return text("start.codeLength");
    case "key-characters":
      return text("start.keyCharacters", { characters: entry.characters });
    case "key-length":
      return text("start.keyLength", { count: entry.missing });
    case "key-too-long":
      return text("start.keyTooLong");
    case "recovery-characters":
      return text("start.recoveryCharacters", { characters: entry.characters });
    case "recovery-length":
      return text("start.recoveryLength", { count: entry.missing });
    case "recovery-too-long":
      return text("start.recoveryTooLong");
    default:
      return undefined;
  }
}

/** The first screen. The same field starts a new space, joins an existing one or comes back. */
export function StartScreen({
  onScan,
  onEnter,
  isBusy,
  problem,
  notice,
  focusEntry = false,
}: StartScreenProps) {
  const text = useText();
  const [value, setValue] = useState("");
  /** Null while the person changes the text: an old message would only confuse. */
  const [checked, setChecked] = useState<StartEntry | null>(null);
  const error =
    checked && (isValid(checked) ? problem && text(`start.${problem}`) : explain(text, checked));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (isBusy) return;
    const entry = readStartEntry(value);
    setChecked(entry);
    if (isValid(entry)) onEnter(entry);
  };

  return (
    <div className="mx-auto flex w-full max-w-100 flex-col gap-6 px-5 py-10">
      <Logo className="h-11 self-start" />
      <div>
        <h1 className="font-semibold text-title">{text("start.title")}</h1>
        <p className="mt-2 text-body text-muted">
          {text(onScan ? "start.bodyScan" : "start.body")}
        </p>
      </div>
      {notice && (
        <p
          role="status"
          className="flex gap-2.5 rounded-card bg-warning-soft px-4 py-3 text-label text-warning-text"
        >
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {text(`start.${notice}`)}
        </p>
      )}
      {onScan && (
        <>
          <Button variant="primary" size="lg" icon={<ScanLine />} onClick={onScan}>
            {text("start.scan")}
          </Button>
          <p className="flex items-center gap-3 text-label text-muted before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">
            {text("start.or")}
          </p>
        </>
      )}
      <form noValidate onSubmit={submit} className="flex flex-col gap-5">
        <Input
          label={text("start.entryLabel")}
          hint={text("start.entryHint")}
          error={(!isBusy && error) || undefined}
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            setChecked(null);
          }}
          autoFocus={focusEntry || !onScan}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
        />
        <Button
          type="submit"
          size="lg"
          loading={isBusy}
          variant={onScan ? "secondary" : "primary"}
          icon={<ArrowRight />}
        >
          {text("start.submit")}
        </Button>
      </form>
    </div>
  );
}
