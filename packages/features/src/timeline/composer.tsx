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
import { type KeyboardEvent, useRef, useState } from "react";
import { useLocale, useText } from "../locale.tsx";
import { formatNames } from "./format.ts";

export interface Recipient {
  id: string;
  name: string;
}

export interface ComposerProps {
  recipients: readonly Recipient[];
  onSendText: (text: string, to: readonly string[]) => void;
  onSendFiles: (files: readonly File[], to: readonly string[]) => void;
  /** Puts one big clipboard button first. For phones, where nothing is copied by shortcut. */
  onSendClipboard?: (to: readonly string[]) => void;
}

/**
 * Sends to every device unless some are picked, and forgets the pick after one send.
 * A choice that stays on would quietly leave devices out the next day.
 */
export function Composer({ recipients, onSendText, onSendFiles, onSendClipboard }: ComposerProps) {
  const text = useText();
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [draft, setDraft] = useState("");
  const [writing, setWriting] = useState(!onSendClipboard);
  const fileInput = useRef<HTMLInputElement>(null);
  const to = picked.length > 0 ? picked : recipients.map(({ id }) => id);

  const sendText = () => {
    if (!draft.trim()) return;
    onSendText(draft, to);
    setDraft("");
    setPicked([]);
    if (onSendClipboard) setWriting(false);
  };
  const handleKey = (event: KeyboardEvent) => {
    // Enter also ends a Korean syllable that is still being typed.
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    sendText();
  };
  const fileButton = (
    <>
      <input
        ref={fileInput}
        type="file"
        multiple
        hidden
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          if (files.length === 0) return;
          onSendFiles(files, to);
          setPicked([]);
        }}
      />
      <IconButton
        size="lg"
        variant="secondary"
        label={text("compose.file")}
        onClick={() => fileInput.current?.click()}
      >
        <Paperclip />
      </IconButton>
    </>
  );

  return (
    <div className="flex flex-col gap-2.5">
      {recipients.length > 1 && <RecipientPicker {...{ recipients, picked }} onPick={setPicked} />}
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
            onClick={() => {
              onSendClipboard?.(to);
              setPicked([]);
            }}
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
  const locale = useLocale();
  const names = recipients.filter(({ id }) => picked.includes(id)).map(({ name }) => name);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button size="sm" variant="ghost" className="max-w-full self-start">
          <span className="flex items-center gap-1">
            {names.length === 0
              ? text("compose.toAll")
              : text("compose.toSome", { devices: formatNames(names, locale) })}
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
