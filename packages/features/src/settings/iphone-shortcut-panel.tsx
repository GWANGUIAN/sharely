import { Button } from "@sharely/ui";
import { useValue } from "../hooks.ts";
import { useText } from "../locale.tsx";
import type { IphoneShortcut } from "../state/iphone-shortcut.ts";

interface IphoneShortcutPanelProps {
  shortcut: IphoneShortcut;
  /** Opens the page of Apple that adds the shortcut. */
  onInstall: () => void;
}

/** Says first what is different: the relay sees what the shortcut sends. */
export function IphoneShortcutPanel({ shortcut, onInstall }: IphoneShortcutPanelProps) {
  const text = useText();
  const isOn = useValue(shortcut.isOn);
  const isBusy = useValue(shortcut.isBusy);
  const token = useValue(shortcut.token);
  if (token !== null) return <Install {...{ shortcut, onInstall }} />;
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-body">{text("iphoneShortcut.body")}</p>
      <p className="text-label text-muted">{text("iphoneShortcut.privacy")}</p>
      <div className="flex flex-wrap gap-2.5">
        <Button loading={isBusy} onClick={() => void shortcut.create()}>
          {text(isOn ? "iphoneShortcut.again" : "iphoneShortcut.turnOn")}
        </Button>
        {isOn && (
          <Button variant="ghost" disabled={isBusy} onClick={() => void shortcut.turnOff()}>
            {text("iphoneShortcut.turnOff")}
          </Button>
        )}
      </div>
    </div>
  );
}

const steps = ["stepCopy", "stepInstall", "stepPaste"] as const;

function Install({ shortcut, onInstall }: IphoneShortcutPanelProps) {
  const text = useText();
  return (
    <div className="flex flex-col gap-4">
      <ol className="flex list-decimal flex-col gap-2 pl-5 text-body">
        {steps.map((step) => (
          <li key={step}>{text(`iphoneShortcut.${step}`)}</li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2.5">
        <Button variant="primary" onClick={() => void shortcut.copy()}>
          {text("iphoneShortcut.copy")}
        </Button>
        <Button onClick={onInstall}>{text("iphoneShortcut.install")}</Button>
        <Button variant="ghost" onClick={shortcut.finish}>
          {text("iphoneShortcut.done")}
        </Button>
      </div>
      <p className="text-label text-muted">{text("iphoneShortcut.where")}</p>
      <p className="text-label text-muted">{text("iphoneShortcut.keepPrivate")}</p>
    </div>
  );
}
