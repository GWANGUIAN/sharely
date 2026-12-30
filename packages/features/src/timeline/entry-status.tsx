import type { Locale, MessageKey, Translate } from "@sharely/i18n";
import { Button, Progress } from "@sharely/ui";
import { CircleAlert, Clock, Moon } from "lucide-react";
import type { ReactNode } from "react";
import { useLocale, useText } from "../locale.tsx";
import { type Delivery, type Entry, isMine, type Movement } from "./entry.ts";
import { formatDuration, formatNames } from "./format.ts";

export interface EntryStatusActions {
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onRetry: (id: string) => void;
  onDownload: (id: string) => void;
  onChooseFile: (id: string) => void;
}

type Failure = Extract<Delivery, { state: "failed" }>;
type Reasons = Record<Failure["reason"], MessageKey>;

const sendFailures = {
  expired: "item.expiredMine",
  "file-changed": "item.failedChanged",
  "file-missing": "item.failedMissing",
  "file-denied": "item.failedDenied",
  "disk-full": "item.failedDiskFull",
  "too-large": "item.failedTooLarge",
  "relay-full": "item.failedRelayFull",
  damaged: "item.failedChanged",
  refused: "item.failedRefused",
} as const satisfies Reasons;

const receiveFailures = {
  expired: "item.expiredPlain",
  "file-changed": "item.failedDamaged",
  "file-missing": "item.failedSave",
  "file-denied": "item.failedSave",
  "disk-full": "item.failedDiskFull",
  "too-large": "item.failedSave",
  "relay-full": "item.failedSave",
  damaged: "item.failedDamaged",
  refused: "item.failedSave",
} as const satisfies Reasons;

/** Whether the item needs a line of its own. What just works is part of the description. */
export const hasStatus = ({ delivery }: Entry) =>
  delivery.state !== "received" && (delivery.state !== "sent" || delivery.pending.length > 0);

export interface EntryStatusProps {
  entry: Entry;
  /** Names the progress for screen readers. */
  title: string;
  actions: EntryStatusActions & { onDelete: (entry: Entry) => void };
}

/** What happens to the item now, always with the next thing to do when it is stuck. */
export function EntryStatus({ entry, title, actions }: EntryStatusProps) {
  const text = useText();
  const locale = useLocale();
  const { id, delivery } = entry;
  const mine = isMine(entry);
  switch (delivery.state) {
    case "received":
      return null;
    case "waiting":
      return <Line icon={<Clock />}>{text(mine ? "item.waiting" : "item.waitingToReceive")}</Line>;
    case "sent":
      return (
        <Line icon={<Moon />}>
          {text("item.pending", { devices: formatNames(delivery.pending) })}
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
              // Text is gone before anyone could press it.
              entry.size !== null &&
              (delivery.isPaused ? (
                <Small onClick={() => actions.onResume(id)}>{text("item.resume")}</Small>
              ) : (
                <Small onClick={() => actions.onPause(id)}>{text("item.pause")}</Small>
              ))
            }
          >
            {describe(text, locale, delivery, mine)}
          </Line>
          {entry.size !== null && <Progress label={title} value={delivery.percent} />}
        </div>
      );
    case "failed":
      return (
        <Line
          icon={delivery.reason === "expired" ? <Clock /> : <CircleAlert />}
          tone={delivery.reason === "expired" ? "muted" : "danger"}
          action={<NextStep {...{ entry, delivery, actions }} />}
        >
          {reasonOf(text, entry, delivery)}
        </Line>
      );
  }
}

function NextStep({
  entry,
  delivery,
  actions,
}: Pick<EntryStatusProps, "entry" | "actions"> & { delivery: Failure }) {
  const text = useText();
  const { id } = entry;
  switch (delivery.next) {
    case "retry": {
      const isAgain = delivery.reason === "expired" && isMine(entry);
      return (
        <Small onClick={() => actions.onRetry(id)}>
          {text(isAgain ? "item.sendAgain" : "item.retry")}
        </Small>
      );
    }
    case "choose-file":
      return <Small onClick={() => actions.onChooseFile(id)}>{text("item.chooseFile")}</Small>;
    case "remove":
      return <Small onClick={() => actions.onDelete(entry)}>{text("item.remove")}</Small>;
  }
}

function reasonOf(text: Translate, entry: Entry, { reason }: Failure): string {
  if (isMine(entry)) return text(sendFailures[reason]);
  if (reason === "expired" && entry.sender.kind === "device") {
    return text("item.expired", { device: entry.sender.name });
  }
  return text(receiveFailures[reason]);
}

function describe(text: Translate, locale: Locale, movement: Movement, mine: boolean): string {
  const { percent, secondsLeft, isPaused } = movement;
  if (isPaused) {
    return percent === null ? text("item.paused") : text("item.pausedPercent", { percent });
  }
  const step = mine ? "sending" : "receiving";
  if (percent === null) return text(`item.${step}`);
  if (secondsLeft === null) return text(`item.${step}Percent`, { percent });
  return text(`item.${step}Time`, { percent, time: formatDuration(secondsLeft, locale) });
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
  tone?: "danger" | "muted";
  action?: ReactNode;
  children: ReactNode;
}

function Line({ icon, tone = "muted", action, children }: LineProps) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <p
        className={`flex min-w-40 flex-1 gap-1.5 text-label ${tone === "danger" ? "text-danger-text" : "text-muted"}`}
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
