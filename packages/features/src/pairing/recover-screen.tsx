import { Button } from "@sharely/ui";
import { CircleAlert } from "lucide-react";
import { useText } from "../locale.tsx";
import type { StartProblem } from "../state/start.ts";

export interface RecoverScreenProps {
  isBusy: boolean;
  problem: StartProblem | null;
  onRecover: () => void;
  onBack: () => void;
}

/** Says what the code does before it does it: a device that still works would be cut off. */
export function RecoverScreen({ isBusy, problem, onRecover, onBack }: RecoverScreenProps) {
  const text = useText();
  return (
    <div className="mx-auto flex w-full max-w-100 flex-col gap-6 px-5 py-10">
      <div role="status">
        <h1 className="font-semibold text-title">{text("recover.title")}</h1>
        <p className="mt-2 text-body text-muted">{text("recover.body")}</p>
      </div>
      <ul className="flex list-disc flex-col gap-2 pl-5 text-body">
        <li>{text("recover.devices")}</li>
        <li>{text("recover.items")}</li>
      </ul>
      {problem && !isBusy && (
        <p role="alert" className="flex gap-2.5 text-danger-text text-label">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {text(`start.${problem}`)}
        </p>
      )}
      <div className="flex flex-col gap-2.5">
        <Button variant="primary" size="lg" loading={isBusy} onClick={onRecover}>
          {text("recover.action")}
        </Button>
        <Button size="lg" disabled={isBusy} onClick={onBack}>
          {text("common.cancel")}
        </Button>
      </div>
    </div>
  );
}
