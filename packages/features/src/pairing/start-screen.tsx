import type { Translate } from "@sharely/i18n";
import { Button, Input, Logo } from "@sharely/ui";
import { ArrowRight, CircleAlert, ScanLine } from "lucide-react";
import { type FormEvent, useState } from "react";
import { useText } from "../locale.tsx";
import { readStartEntry, type StartEntry } from "./start-entry.ts";

export type StartFailure =
  "keyRejected" | "keyUsed" | "codeWrong" | "recoveryRejected" | "codeReplaced" | "offline";

export type ValidEntry = Extract<StartEntry, { kind: "code" | "key" | "recovery" }>;

export interface StartScreenProps {
  /** Shows scanning first. Leave out on devices without a scanner. */
  onScan?: () => void;
  /** Gets a complete code or key and returns why it did not work. */
  onEnter: (entry: ValidEntry) => StartFailure | null;
  /** Why an earlier connection ended. */
  notice?: "cancelled" | "mismatch" | undefined;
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
    default:
      return undefined;
  }
}

/** The first screen. The same field starts a new space or joins an existing one. */
export function StartScreen({ onScan, onEnter, notice, focusEntry = false }: StartScreenProps) {
  const text = useText();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string>();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const entry = readStartEntry(value);
    if (entry.kind !== "code" && entry.kind !== "key" && entry.kind !== "recovery") {
      setError(explain(text, entry));
      return;
    }
    const failure = onEnter(entry);
    setError(failure ? text(`start.${failure}`) : undefined);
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
          error={error}
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            setError(undefined);
          }}
          autoFocus={focusEntry || !onScan}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
        />
        <Button
          type="submit"
          size="lg"
          variant={onScan ? "secondary" : "primary"}
          icon={<ArrowRight />}
        >
          {text("start.submit")}
        </Button>
      </form>
    </div>
  );
}
