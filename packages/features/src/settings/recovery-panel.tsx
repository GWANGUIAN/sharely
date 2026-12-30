import { Button } from "@sharely/ui";
import { useValue } from "../hooks.ts";
import { useText } from "../locale.tsx";
import type { RecoveryCodes } from "../state/recovery-code.ts";

export function RecoveryPanel({ recovery }: { recovery: RecoveryCodes }) {
  const code = useValue(recovery.code);
  return code === null ? (
    <RecoveryStatus recovery={recovery} />
  ) : (
    <NewCode code={code} recovery={recovery} />
  );
}

function RecoveryStatus({ recovery }: { recovery: RecoveryCodes }) {
  const text = useText();
  const state = useValue(recovery.state);
  const isBusy = useValue(recovery.isBusy);
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-label text-muted">{text(`recovery.${state}`)}</p>
      <div className="flex flex-wrap gap-2.5">
        <Button loading={isBusy} onClick={() => void recovery.create()}>
          {text(state === "on" ? "recovery.replace" : "recovery.create")}
        </Button>
        {state !== "off" && (
          <Button variant="ghost" disabled={isBusy} onClick={() => void recovery.remove()}>
            {text("recovery.remove")}
          </Button>
        )}
      </div>
    </div>
  );
}

function NewCode({ code, recovery }: { code: string; recovery: RecoveryCodes }) {
  const text = useText();
  return (
    <div className="flex flex-col gap-3">
      <output
        aria-label={text("recovery.title")}
        className="rounded-card border border-line-strong bg-field p-4 text-center font-semibold text-heading tabular-nums"
      >
        {code.match(/[^-]+-?/g)?.map((group, index) => (
          <span key={index} className="inline-block">
            {group}
          </span>
        ))}
      </output>
      <p className="text-body">{text("recovery.keep")}</p>
      <p className="text-label text-muted">{text("recovery.use")}</p>
      <div className="flex flex-wrap gap-2.5">
        <Button onClick={() => void recovery.copy()}>{text("recovery.copy")}</Button>
        <Button variant="primary" onClick={recovery.finish}>
          {text("recovery.done")}
        </Button>
      </div>
    </div>
  );
}
