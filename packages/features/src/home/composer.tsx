import type { Targets } from "@sharely/core";
import {
  Button,
  Checkbox,
  IconButton,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Textarea,
} from "@sharely/ui";
import { ChevronDown, ClipboardPaste, Paperclip, Pencil, Send } from "lucide-react";
import { type ClipboardEvent, type KeyboardEvent, useState } from "react";
import { useText } from "../locale.tsx";
import { formatNames } from "../timeline/format.ts";

export interface Recipient {
  id: string;
  name: string;
}

export interface ComposerProps {
  recipients: readonly Recipient[];
  /** Returns whether it was sent. Otherwise the text comes back. */
  onSendText: (text: string, to: Targets) => Promise<boolean>;
  /** Opens the window for choosing files. */
  onPickFiles: (to: Targets) => void;
  onSendFiles: (files: readonly File[], to: Targets) => void;
  /** Puts one big clipboard button first. For phones, where nothing is copied by shortcut. */
  onSendClipboard?: (to: Targets) => void;
  /** The system asks before each look at the clipboard, so the button says what comes next. */
  asksForClipboard?: boolean;
}

/**
 * Sends to every device unless some are picked, and forgets the pick after one send.
 * A choice that stays on would quietly leave devices out the next day.
 */
export function Composer({
  recipients,
  onSendText,
  onPickFiles,
  onSendFiles,
  onSendClipboard,
  asksForClipboard = false,
}: ComposerProps) {
  const text = useText();
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const [draft, setDraft] = useState("");
  const [writing, setWriting] = useState(!onSendClipboard);
  // A device can leave while it is picked.
  const picked = chosen.filter((id) => recipients.some((recipient) => recipient.id === id));
  const send = (action: (to: Targets) => void) => {
    action(picked.length > 0 ? picked : "all");
    setChosen([]);
  };

  const sendText = () => {
    if (!draft.trim()) return;
    send(async (to) => {
      setDraft("");
      const isSent = await onSendText(draft, to);
      if (!isSent) setDraft((current) => current || draft);
      else if (onSendClipboard) setWriting(false);
    });
  };
  const handleKey = (event: KeyboardEvent) => {
    // Enter also ends a Korean syllable that is still being typed.
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    sendText();
  };
  const handlePaste = (event: ClipboardEvent) => {
    const files = [...event.clipboardData.files];
    if (files.length === 0) return;
    event.preventDefault();
    send((to) => onSendFiles(files, to));
  };
  const fileButton = (
    <IconButton
      size="lg"
      variant="secondary"
      label={text("compose.file")}
      onClick={() => send(onPickFiles)}
    >
      <Paperclip />
    </IconButton>
  );

  return (
    <div className="flex flex-col gap-2.5">
      {recipients.length > 1 && <RecipientPicker {...{ recipients, picked }} onPick={setChosen} />}
      {writing ? (
        <div className="flex items-end gap-2.5">
          {fileButton}
          <Textarea
            compact
            hideLabel
            label={text("compose.label")}
            placeholder={text("compose.placeholder")}
            className="min-w-0 flex-1 gap-0!"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={handleKey}
            onPaste={handlePaste}
            autoFocus={Boolean(onSendClipboard)}
          />
          <IconButton
            size="lg"
            variant="primary"
            label={text("compose.send")}
            disabled={!draft.trim()}
            onClick={sendText}
          >
            <Send />
          </IconButton>
        </div>
      ) : (
        <div className="flex gap-2.5">
          <Button
            variant="primary"
            size="lg"
            icon={<ClipboardPaste />}
            className="min-w-0 flex-1 px-3!"
            onClick={() => onSendClipboard && send(onSendClipboard)}
          >
            {text("compose.clipboard")}
          </Button>
          {fileButton}
          <IconButton
            size="lg"
            variant="secondary"
            label={text("compose.write")}
            onClick={() => setWriting(true)}
          >
            <Pencil />
          </IconButton>
        </div>
      )}
      {!writing && asksForClipboard && (
        <p className="text-label text-muted">{text("compose.clipboardAsks")}</p>
      )}
    </div>
  );
}

interface RecipientPickerProps {
  recipients: readonly Recipient[];
  /** Empty for all devices. */
  picked: readonly string[];
  onPick: (ids: readonly string[]) => void;
}

function RecipientPicker({ recipients, picked, onPick }: RecipientPickerProps) {
  const text = useText();
  const names = recipients.filter(({ id }) => picked.includes(id)).map(({ name }) => name);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button size="sm" variant="ghost" className="max-w-full self-start">
          <span className="flex items-center gap-1">
            {names.length === 0
              ? text("compose.toAll")
              : text("compose.toSome", { devices: formatNames(names) })}
            <ChevronDown aria-hidden="true" className="size-4 shrink-0" />
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent label={text("compose.recipients")} align="start">
        {recipients.map(({ id, name }) => (
          <Checkbox
            key={id}
            label={name}
            checked={picked.length === 0 || picked.includes(id)}
            onCheckedChange={() => onPick(toggle(recipients, picked, id))}
          />
        ))}
        <p className="mt-2 text-label text-muted">{text("compose.recipientsBody")}</p>
      </PopoverContent>
    </Popover>
  );
}

/** Picking everyone or no one both mean all devices. */
function toggle(recipients: readonly Recipient[], picked: readonly string[], id: string) {
  const current = picked.length === 0 ? recipients.map((recipient) => recipient.id) : picked;
  const next = current.includes(id) ? current.filter((other) => other !== id) : [...current, id];
  return next.length === recipients.length ? [] : next;
}
