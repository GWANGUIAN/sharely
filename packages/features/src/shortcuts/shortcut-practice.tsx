import { Button, Card, KeyCombo } from "@sharely/ui";
import { useText } from "../locale.tsx";
import { keysOf, type Shortcut } from "./shortcut.ts";

export interface ShortcutPracticeProps {
  shortcut: Shortcut;
  sentence: string;
  onSkip: () => void;
}

/** Shown once on a computer. The sentence counts as selected, so only the keys are left to press. */
export function ShortcutPractice({ shortcut, sentence, onSkip }: ShortcutPracticeProps) {
  const text = useText();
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
