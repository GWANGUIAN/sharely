import { Button } from "@sharely/ui";
import { useValue } from "../hooks.ts";
import { useText } from "../locale.tsx";
import type { Updates } from "../state/updates.ts";
import { progressOf } from "./update-text.ts";

/** The version of the app, and the way to a newer one. */
export function UpdatePanel({ updates }: { updates: Updates }) {
  const text = useText();
  const state = useValue(updates.state);
  const progress = progressOf(text, state);
  return (
    <div className="flex flex-col items-start gap-3">
      {updates.current && (
        <p className="text-label text-muted">
          {text("update.current", { version: updates.current })}
        </p>
      )}
      {state.step === "available" && (
        <>
          <p className="font-semibold text-body">
            {text("update.available", { version: state.version })}
          </p>
          <p className="text-label text-muted">
            {text(updates.way === "restart" ? "update.restartBody" : "update.byHandBody")}
          </p>
          <Button variant="primary" onClick={() => void updates.install()}>
            {text(updates.way === "restart" ? "update.now" : "update.download")}
          </Button>
        </>
      )}
      {(state.step === "failed" || ["idle", "checking", "latest"].includes(state.step)) && (
        <Button loading={state.step === "checking"} onClick={() => void updates.check()}>
          {text("update.check")}
        </Button>
      )}
      <p role="status" className="text-label empty:hidden">
        {state.step === "latest" && text("update.latest")}
        {progress}
      </p>
    </div>
  );
}
