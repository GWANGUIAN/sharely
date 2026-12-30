import { Avatar, type AvatarProps, Button, Card, Input } from "@sharely/ui";
import { type FormEvent, useState } from "react";
import { useText } from "../locale.tsx";

export interface JoinedCardProps {
  name: string;
  device: AvatarProps["device"];
  onRename: (name: string) => void;
  /** Left out on a computer, where practicing the shortcut sends the first item. */
  onSendFirst?: (() => void) | undefined;
}

/** On the new device. The name is already filled in, so changing it is optional. */
export function JoinedCard({ name, device, onRename, onSendFirst }: JoinedCardProps) {
  const text = useText();
  const [draft, setDraft] = useState<string | null>(null);
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!draft?.trim()) return;
    onRename(draft.trim());
    setDraft(null);
  };
  return (
    <Card>
      <div className="flex items-start gap-4">
        <Avatar device={device} />
        <div className="min-w-0 flex-1">
          <div role="status">
            <h2 className="font-semibold text-heading">{text("joined.title")}</h2>
          </div>
          {draft === null ? (
            <>
              <p className="mt-1 text-body text-muted">{text("joined.body", { device: name })}</p>
              <div className="mt-4 flex flex-wrap gap-2.5">
                {onSendFirst && (
                  <Button variant="primary" onClick={onSendFirst}>
                    {text("joined.sendFirst")}
                  </Button>
                )}
                <Button variant="ghost" onClick={() => setDraft(name)}>
                  {text("joined.rename")}
                </Button>
              </div>
            </>
          ) : (
            <form noValidate onSubmit={save} className="mt-3 flex flex-col gap-4">
              <Input
                label={text("joined.name")}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                error={draft.trim() ? undefined : text("joined.nameEmpty")}
                autoFocus
              />
              <div className="flex gap-2.5">
                <Button type="submit" variant="primary">
                  {text("joined.save")}
                </Button>
                <Button variant="ghost" onClick={() => setDraft(null)}>
                  {text("common.cancel")}
                </Button>
              </div>
            </form>
          )}
        </div>
      </div>
    </Card>
  );
}

export interface JoinedNoticeProps {
  name: string;
  device: AvatarProps["device"];
  /** Set while the connection can still be taken back. */
  undo?: { secondsLeft: number; onUndo: () => void } | undefined;
}

/** On the device that showed the QR code: scanning connects at once, so this is the way back. */
export function JoinedNotice({ name, device, undo }: JoinedNoticeProps) {
  const text = useText();
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-4">
        <Avatar device={device} status="online" />
        <div className="min-w-40 flex-1">
          <div role="status">
            <h2 className="font-semibold text-body">{text("joined.other", { device: name })}</h2>
          </div>
          {undo && (
            <p className="text-label text-muted tabular-nums">
              {text("joined.undoBody", { seconds: undo.secondsLeft })}
            </p>
          )}
        </div>
        {undo && <Button onClick={undo.onUndo}>{text("joined.undo")}</Button>}
      </div>
    </Card>
  );
}
