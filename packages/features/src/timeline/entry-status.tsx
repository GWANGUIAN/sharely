import type { Translate } from "@sharely/i18n";
import { Button, Progress } from "@sharely/ui";
import { CircleAlert, Clock, Moon } from "lucide-react";
import type { ReactNode } from "react";
import { useLocale, useText } from "../locale.tsx";
import type { Entry } from "./entry.ts";
import { formatNames } from "./format.ts";

export interface EntryActions {
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onRetry: (id: string) => void;
  onDownload: (id: string) => void;
  onChooseFile: (id: string) => void;
  onRemove: (id: string) => void;
}

const failures = {
  connection: "item.failedConnection",
  tooLarge: "item.failedTooLarge",
  missing: "item.failedMissing",
} as const;

/** What happens to the item now, always with the next thing to do when it is stuck. */
export function EntryStatus({ entry, actions }: { entry: Entry; actions: EntryActions }) {
  const text = useText();
  const locale = useLocale();
  const { id, mine, delivery } = entry;
  switch (delivery.state) {
    case "received":
      return null;
    case "waiting":
      return <Line icon={<Clock />}>{text("item.waiting")}</Line>;
    case "sent":
      return (
        <Line icon={<Moon />}>
          {text("item.pending", { devices: formatNames(delivery.pending, locale) })}
        </Line>
      );
    case "offered":
      return (
        <Line
          action={<Small onClick={() => actions.onDownload(id)}>{text("item.download")}</Small>}
        >
          {text("item.offered")}
        </Line>
      );
    case "moving":
      return (
        <div className="flex flex-col gap-1.5">
          <Line
            action={
              delivery.paused ? (
                <Small onClick={() => actions.onResume(id)}>{text("item.resume")}</Small>
              ) : (
                <Small onClick={() => actions.onPause(id)}>{text("item.pause")}</Small>
              )
            }
          >
            {movement(text, delivery, mine)}
          </Line>
          <Progress label={entry.body} value={delivery.percent} />
        </div>
      );
    case "failed":
      return (
        <Line
          icon={<CircleAlert />}
          tone="danger"
          action={
            delivery.reason === "connection" ? (
              <Small onClick={() => actions.onRetry(id)}>{text("item.retry")}</Small>
            ) : (
              <Small onClick={() => actions.onChooseFile(id)}>{text("item.chooseFile")}</Small>
            )
          }
        >
          {text(failures[delivery.reason])}
        </Line>
      );
    case "expired":
      return (
        <Line
          icon={<Clock />}
          action={
            mine ? (
              <Small onClick={() => actions.onRetry(id)}>{text("item.sendAgain")}</Small>
            ) : (
              <Small onClick={() => actions.onRemove(id)}>{text("item.remove")}</Small>
            )
          }
        >
          {mine ? text("item.expiredMine") : text("item.expired", { device: entry.from })}
        </Line>
      );
  }
}

function movement(
  text: Translate,
  { percent, secondsLeft, paused }: Extract<Entry["delivery"], { state: "moving" }>,
  mine: boolean,
) {
  if (paused) return text("item.paused", { percent });
  return text(mine ? "item.sending" : "item.receiving", { percent, seconds: secondsLeft });
}

function Small({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <Button size="sm" onClick={onClick}>
      {children}
    </Button>
  );
}

interface LineProps {
  icon?: ReactNode;
  tone?: "danger";
  action?: ReactNode;
  children: ReactNode;
}

function Line({ icon, tone, action, children }: LineProps) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <p
        className={`flex min-w-40 flex-1 gap-1.5 text-label ${tone ? "text-danger-text" : "text-muted"}`}
      >
        {icon && (
          <span aria-hidden="true" className="mt-0.5 shrink-0 *:size-4">
            {icon}
          </span>
        )}
        <span className="tabular-nums">{children}</span>
      </p>
      {action && <div className="relative z-10">{action}</div>}
    </div>
  );
}
