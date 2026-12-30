import type { Targets } from "@sharely/core";
import type { ItemFailure, ItemRecord, ItemState } from "./records.ts";

export type ItemBody =
  /** Of a long text, `text` is only the beginning. `readText` returns all of it. */
  | { kind: "text"; text: string; isPreview: boolean }
  | { kind: "link"; url: string; title: string | null }
  | {
      kind: "file" | "image";
      name: string;
      mime: string;
      size: number;
      /** Small picture as a base64url WebP or JPEG. */
      preview: string | null;
      /** Opens the file with `FilePort.open`, once it is complete. */
      ref: string | null;
    }
  /** Made by a newer app: "update to see this item". */
  | { kind: "unknown" };

export type ItemProgress =
  | Exclude<ItemState, { step: "downloading" | "failed" }>
  | Omit<Extract<ItemState, { step: "downloading" }>, "done">
  /** `canRetry` is false when trying again needs the file, or cannot help. */
  | { step: "failed"; reason: ItemFailure; canRetry: boolean };

/** What a screen may know about an item. File keys are not part of it. */
export interface Item {
  itemId: string;
  direction: "sent" | "received";
  /** Null for the iPhone shortcut. */
  senderId: string | null;
  targets: Targets;
  /** Name of the app where it was copied, if known. */
  sourceApp: string | null;
  createdAt: number;
  /** After this, devices that do not have it yet cannot get it any more. */
  expiresAt: number;
  isPinned: boolean;
  body: ItemBody;
  state: ItemProgress;
}

export function viewItem(record: ItemRecord): Item {
  const { itemId, direction, senderId, targets, createdAt, expiresAt, isPinned, content } = record;
  const sourceApp = ("source" in content ? content.source?.app : null) ?? null;
  const state = viewState(record);
  const body = viewBody(record);
  const header = { itemId, direction, senderId, targets, sourceApp, createdAt, expiresAt };
  return { ...header, isPinned, body, state };
}

function viewBody({ content, local }: ItemRecord): ItemBody {
  switch (content.kind) {
    case "unknown":
      return { kind: "unknown" };
    case "link":
      return { kind: "link", url: content.url, title: content.title ?? null };
    case "text":
      return "text" in content
        ? { kind: "text", text: content.text, isPreview: false }
        : { kind: "text", text: content.preview, isPreview: true };
    default: {
      const { kind, name, mime, file } = content;
      const preview = content.kind === "image" ? (content.preview ?? null) : null;
      return { kind, name, mime, size: file.size, preview, ref: local?.ref ?? null };
    }
  }
}

function viewState({ state, direction, content, local }: ItemRecord): ItemProgress {
  if (state.step === "downloading") {
    const { step, phase, transferred } = state;
    return { step, phase, transferred };
  }
  if (state.step !== "failed") return state;
  const { reason } = state;
  if (direction === "received") {
    return { ...state, canRetry: reason !== "expired" };
  }
  const needsFile = (content.kind === "file" || content.kind === "image") && !local?.ref;
  const isFinal = reason === "file-missing" || reason === "file-denied" || reason === "too-large";
  return { ...state, canRetry: !isFinal && !needsFile };
}
