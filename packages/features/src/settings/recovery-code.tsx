import { Button } from "@sharely/ui";
import { useState } from "react";
import { useText } from "../locale.tsx";

export interface RecoveryCodeProps {
  /** A code exists already. It cannot be shown again. */
  active: boolean;
  onCreate: () => string;
  onCopy: (code: string) => void;
}

export function RecoveryCode({ active, onCreate, onCopy }: RecoveryCodeProps) {
  const text = useText();
  const [code, setCode] = useState<string | null>(null);
  if (code === null) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="text-label text-muted">{text(active ? "recovery.on" : "recovery.body")}</p>
        <Button size="sm" onClick={() => setCode(onCreate())}>
          {text(active ? "recovery.replace" : "recovery.create")}
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <p className="rounded-card border border-line-strong bg-field p-4 text-center font-semibold text-heading tabular-nums">
        {code.split("-").map((group) => (
          <span key={group} className="mx-1.5 inline-block">
            {group}
          </span>
        ))}
      </p>
      <p className="text-body">{text("recovery.keep")}</p>
      <p className="text-label text-muted">{text("recovery.use")}</p>
      <div className="flex flex-wrap gap-2.5">
        <Button onClick={() => onCopy(code)}>{text("recovery.copy")}</Button>
        <Button variant="primary" onClick={() => setCode(null)}>
          {text("recovery.done")}
        </Button>
      </div>
    </div>
  );
}
