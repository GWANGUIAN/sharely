import { useText } from "@sharely/features";
import { Button } from "@sharely/ui";
import { useSyncExternalStore } from "react";
import type { Push } from "../push.ts";

/** Whether notifications really arrive. The permission alone does not say that. */
export function PushStatus({ push }: { push: Push }) {
  const text = useText();
  const state = useSyncExternalStore(push.state.subscribe, push.state.get);
  if (state === "off") return null;
  return (
    <div className="flex flex-col items-start gap-3">
      <p role="status" className="text-label text-muted">
        {text(`webPush.${state}`)}
      </p>
      {state === "failed" && <Button onClick={push.retry}>{text("webPush.retry")}</Button>}
    </div>
  );
}
