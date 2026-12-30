import { Button, Card } from "@sharely/ui";
import { Check, CircleAlert, Clock, Lock, TextSelect } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useText } from "../locale.tsx";
import { formatNames } from "../timeline/format.ts";
import type { HudMessage } from "./hud-message.ts";

export interface ShareHudProps {
  message: HudMessage;
  onSendOnce: () => void;
  onYield: (app: string) => void;
}

/** The small answer to a shortcut, at the corner of the screen over any app. */
export function ShareHud({ message, onSendOnce, onYield }: ShareHudProps) {
  const text = useText();
  const [explained, setExplained] = useState(false);
  switch (message.kind) {
    case "sent": {
      const { overlap } = message;
      return (
        <Hud
          icon={<Check />}
          {...(overlap !== null
            ? {
                detail: text("hud.overlap", { app: overlap }),
                action: (
                  <Button size="sm" onClick={() => onYield(overlap)}>
                    {text("hud.yield", { app: overlap })}
                  </Button>
                ),
              }
            : {})}
        >
          {text("hud.sent", { device: formatNames(message.devices) })}
        </Hud>
      );
    }
    case "protected":
      return (
        <Hud
          icon={<Lock />}
          action={
            <Button size="sm" onClick={onSendOnce}>
              {text("hud.sendOnce")}
            </Button>
          }
        >
          {text("hud.protected")}
        </Hud>
      );
    case "elevated":
      return (
        <Hud
          icon={<CircleAlert />}
          {...(explained
            ? { detail: text("hud.elevatedWhy") }
            : {
                action: (
                  <Button size="sm" onClick={() => setExplained(true)}>
                    {text("hud.why")}
                  </Button>
                ),
              })}
        >
          {text("hud.elevated")}
        </Hud>
      );
    case "yielded":
      return <Hud icon={<Check />}>{text("hud.yielded", { app: message.app })}</Hud>;
    case "offline":
      return <Hud icon={<Clock />}>{text("hud.offline")}</Hud>;
    case "nothing":
      return <Hud icon={<TextSelect />}>{text("hud.nothing")}</Hud>;
    case "nothingToPaste":
      return <Hud icon={<TextSelect />}>{text("hud.nothingToPaste")}</Hud>;
    case "alone":
    case "unreadable":
    case "notPasted":
    case "notSent":
      return <Hud icon={<CircleAlert />}>{text(`hud.${message.kind}`)}</Hud>;
    case "pasted":
      return <Hud icon={<Check />}>{text("hud.pasted")}</Hud>;
  }
}

interface HudProps {
  icon: ReactNode;
  detail?: string;
  action?: ReactNode;
  children: ReactNode;
}

function Hud({ icon, detail, action, children }: HudProps) {
  return (
    <Card className="w-80 max-w-full animate-rise-in px-4 py-3 motion-reduce:animate-fade-in">
      <div role="status" className="flex items-start gap-3">
        <span aria-hidden="true" className="mt-0.5 text-accent-text *:size-5">
          {icon}
        </span>
        <div>
          <p className="font-semibold text-body">{children}</p>
          {detail && <p className="mt-0.5 text-label text-muted">{detail}</p>}
        </div>
      </div>
      {action && <div className="mt-3 pl-8">{action}</div>}
    </Card>
  );
}
