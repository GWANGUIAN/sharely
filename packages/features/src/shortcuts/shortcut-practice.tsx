import { Button, Card, KeyCombo } from "@sharely/ui";
import { useEffect, useRef } from "react";
import { useText } from "../locale.tsx";
import { isSame, keysOf, readShortcut, type Shortcut } from "./shortcut.ts";

export interface ShortcutPracticeProps {
  shortcut: Shortcut;
  /** The sentence was sent with the shortcut. */
  onDone: (sentence: string) => void;
  onSkip: () => void;
}

/** Shown once on a computer. The sentence counts as selected, so only the keys are left to press. */
export function ShortcutPractice({ shortcut, onDone, onSkip }: ShortcutPracticeProps) {
  const text = useText();
  const sentence = text("practice.sentence");
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => {
      const reading = readShortcut(event);
      if (event.repeat || reading.kind !== "shortcut" || !isSame(reading.shortcut, shortcut)) {
        return;
      }
      event.preventDefault();
      done.current(sentence);
    };
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, [shortcut, sentence]);
  return (
    <Card>
      <h2 className="font-semibold text-heading">{text("practice.title")}</h2>
      <p className="mt-1 text-body text-muted">{text("practice.body")}</p>
      <p className="my-4 text-body">
        <mark className="bg-accent text-on-accent">{sentence}</mark>
      </p>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <KeyCombo keys={keysOf(shortcut)} />
        <Button variant="ghost" onClick={onSkip}>
          {text("practice.skip")}
        </Button>
      </div>
    </Card>
  );
}
