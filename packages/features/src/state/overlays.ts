import { createObservable, type Observable } from "@sharely/client";
import type { Unsubscribe } from "@sharely/platform";
import * as z from "zod/mini";
import type { HudMessage } from "../shortcuts/hud-message.ts";
import type { PreviewEntry } from "../shortcuts/paste-preview.tsx";
import type { PanelEntry } from "../shortcuts/quick-panel.tsx";
import type { AppCore } from "./app.ts";
import type { PastePreview, ShortcutRunner } from "./shortcuts.ts";

/** More would only make the panel slow to open. Older items are in the app itself. */
const PANEL_ENTRIES = 200;
const PANEL_TEXT = 2_000;

const names = z.readonly(z.array(z.string()));
const plain = <Kind extends HudMessage["kind"]>(kind: Kind) => z.object({ kind: z.literal(kind) });

const hudMessage: z.ZodMiniType<HudMessage> = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("sent"), devices: names, overlap: z.nullable(z.string()) }),
  z.object({ kind: z.literal("yielded"), app: z.string() }),
  plain("pasted"),
  plain("nothingToPaste"),
  plain("nothing"),
  plain("protected"),
  plain("offline"),
  plain("alone"),
  plain("elevated"),
  plain("unreadable"),
  plain("notPasted"),
  z.object({ kind: z.literal("notAllowed"), isCopied: z.boolean() }),
  plain("clipboardBlocked"),
  z.object({
    kind: z.literal("howToAllow"),
    list: z.enum(["accessibility", "device-control", "protection-override"]),
  }),
  plain("allowed"),
  plain("notSent"),
]);

const panelFields = {
  id: z.string(),
  kind: z.enum(["text", "link", "image", "file", "unknown"]),
  body: z.string(),
  title: z.nullable(z.string()),
  sender: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("device"), name: z.string() }),
    z.object({ kind: z.literal("me") }),
    z.object({ kind: z.literal("shortcut") }),
    z.object({ kind: z.literal("gone") }),
  ]),
  at: z.number(),
};
const panelEntry: z.ZodMiniType<PanelEntry> = z.object(panelFields);
const previewEntry: z.ZodMiniType<PreviewEntry> = z.object({
  ...panelFields,
  picture: z.nullable(z.string().check(z.startsWith("data:image/"))),
  size: z.nullable(z.number()),
});

const overlayState = z.object({
  locale: z.enum(["ko", "en"]),
  keyboard: z.enum(["pc", "mac"]),
  hud: z.nullable(z.object({ message: hudMessage, id: z.number() })),
  /** Null while the panel is closed. `openedAt` is when it opened, for "5 minutes ago". */
  panel: z.nullable(z.object({ entries: z.readonly(z.array(panelEntry)), openedAt: z.number() })),
  /** What the paste shortcut pastes once it is released. Null while it is not held. */
  preview: z.nullable(
    z.object({
      entry: previewEntry,
      index: z.number(),
      count: z.number(),
      openedAt: z.number(),
    }),
  ),
});

const overlayAction = z.discriminatedUnion("type", [
  z.object({ type: z.literal("send-once") }),
  z.object({ type: z.literal("yield"), app: z.string() }),
  z.object({ type: z.literal("request-access") }),
  z.object({ type: z.literal("open-clipboard-settings") }),
  /** The pointer or the focus is on the message. */
  z.object({ type: z.literal("hold") }),
  z.object({ type: z.literal("release") }),
  z.object({ type: z.literal("pick"), id: z.string() }),
  z.object({ type: z.literal("close-panel") }),
]);

/** What the windows over other apps show. Plain data, because each of them is a page of its own. */
export type OverlayState = z.infer<typeof overlayState>;
export type OverlayAction = z.infer<typeof overlayAction>;

/** For what comes from another window. Null when it is something else. */
export const parseOverlayState = (value: unknown): OverlayState | null =>
  overlayState.safeParse(value).data ?? null;
export const parseOverlayAction = (value: unknown): OverlayAction | null =>
  overlayAction.safeParse(value).data ?? null;

export interface Overlays {
  readonly state: Observable<OverlayState>;
  act(action: OverlayAction): void;
  close(): void;
}

/** The answers to the shortcuts and the panel for earlier items, for the space that is open. */
export function watchOverlays(app: AppCore): Overlays {
  let runner: ShortcutRunner | null = null;
  let openedAt: number | null = null;
  let stopSpace: Unsubscribe[] = [];

  const read = (): OverlayState => {
    const isOpen = runner?.isPanelOpen.get() ?? false;
    openedAt = isOpen ? (openedAt ?? app.ports.client.clock.now()) : null;
    return {
      locale: app.locale.get(),
      keyboard: app.ports.shortcuts?.keyboard ?? "pc",
      hud: runner?.hud.get() ?? null,
      panel:
        runner && openedAt !== null
          ? { entries: runner.pasteable.slice(0, PANEL_ENTRIES).map(panelEntryOf), openedAt }
          : null,
      preview: previewOf(runner?.preview.get() ?? null),
    };
  };
  const state = createObservable(read());
  const update = () => state.set(read());
  const follow = () => {
    for (const stop of stopSpace) stop();
    const phase = app.phase.get();
    runner = phase.step === "home" ? phase.space.shortcuts : null;
    stopSpace =
      phase.step === "home" && runner
        ? [
            runner.hud.subscribe(update),
            runner.isPanelOpen.subscribe(update),
            runner.preview.subscribe(update),
            phase.space.entries.subscribe(() => {
              if (runner?.isPanelOpen.get()) update();
            }),
          ]
        : [];
    update();
  };
  const stops = [app.phase.subscribe(follow), app.locale.subscribe(update)];
  follow();

  return {
    state,
    act(action) {
      switch (action.type) {
        case "send-once":
          return void runner?.sendOnce();
        case "yield":
          return void runner?.yieldTo(action.app);
        case "request-access":
          return void runner?.requestAccess();
        case "open-clipboard-settings":
          return void runner?.openClipboardSettings();
        case "hold":
          return runner?.holdHud();
        case "release":
          return runner?.releaseHud();
        case "pick":
          return void runner?.paste(action.id);
        case "close-panel":
          return runner?.closePanel();
      }
    },
    close() {
      for (const stop of [...stops, ...stopSpace]) stop();
    },
  };
}

const previewOf = (preview: PastePreview | null): OverlayState["preview"] => {
  if (!preview) return null;
  const { picture, size } = preview.entry;
  return { ...preview, entry: { ...panelEntryOf(preview.entry), picture, size } };
};

const panelEntryOf = ({ id, kind, body, title, sender, at }: PanelEntry): PanelEntry => ({
  ...{ id, kind, title, sender, at },
  body: body.slice(0, PANEL_TEXT),
});
