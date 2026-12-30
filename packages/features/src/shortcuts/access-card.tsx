import type { Access } from "@sharely/platform";
import { Button, Card } from "@sharely/ui";
import { useText } from "../locale.tsx";
import { copyKeys, type Keyboard } from "./shortcut.ts";

export interface AccessCardProps {
  list: Access["list"];
  keyboard: Keyboard;
  onRequest: () => void;
  /** Left out where the card stays until the permission is there. */
  onLater?: () => void;
}

/** Why the system asks, where to allow it, and what works without it. */
export function AccessCard({ list, keyboard, onRequest, onLater }: AccessCardProps) {
  const text = useText();
  return (
    <Card>
      <h2 className="font-semibold text-heading">{text("access.title")}</h2>
      <p className="mt-1 text-body text-muted">{text("access.body")}</p>
      <p className="mt-3 text-body">{text(`access.${list}`)}</p>
      <p className="mt-3 text-label text-muted">
        {text("access.without", { keys: copyKeys(keyboard) })}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button variant="primary" onClick={onRequest}>
          {text("access.open")}
        </Button>
        {onLater && (
          <Button variant="ghost" onClick={onLater}>
            {text("access.later")}
          </Button>
        )}
      </div>
    </Card>
  );
}
