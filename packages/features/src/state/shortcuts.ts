import { createObservable, type Observable, type SharelyClient } from "@sharely/client";
import type {
  Access,
  ClipboardContent,
  ClipboardSnapshot,
  FrontApp,
  HotkeyArrow,
  HotkeyHold,
  HotkeyPort,
  SelectionError,
  Unsubscribe,
} from "@sharely/platform";
import { type HudMessage, staysLonger } from "../shortcuts/hud-message.ts";
import {
  acceleratorOf,
  isSame,
  type Keyboard,
  overlapsOf,
  type Shortcut,
  type ShortcutAction,
  type Shortcuts,
} from "../shortcuts/shortcut.ts";
import type { Entry } from "../timeline/entry.ts";
import { previewOf, previewUrl } from "./image-preview.ts";
import type { AppPorts, ShortcutPorts } from "./ports.ts";
import type { PreferenceStore } from "./preferences.ts";
import type { Sending } from "./sending.ts";

const HUD_MS = { short: 1_500, long: 8_000 };
const ACTIONS: readonly ShortcutAction[] = ["copy", "paste", "panel"];

/** What is pasted when the person releases the shortcut. */
export interface PastePreview {
  entry: Entry;
  /** Counted from the newest item. */
  index: number;
  count: number;
  openedAt: number;
}

interface Handler {
  onPress: () => void;
  hold?: HotkeyHold;
}

export interface ShortcutRunnerParts {
  ports: AppPorts;
  shortcuts: ShortcutPorts;
  client: SharelyClient;
  preferences: PreferenceStore;
  sending: Sending;
  entries: Observable<readonly Entry[]>;
  isOnline: Observable<boolean>;
  isInFront: () => boolean;
}

/** The shortcuts that work in every program, and the small answers to them. */
export class ShortcutRunner {
  /** For the corner of the screen. */
  readonly hud = createObservable<{ message: HudMessage; id: number } | null>(null);
  /** Whether the window for earlier items is open. */
  readonly isPanelOpen = createObservable(false);
  /** For the middle of the screen, while the paste shortcut is held. */
  readonly preview = createObservable<PastePreview | null>(null);
  /** Shortcuts that belong to another app, so that they do nothing here. */
  readonly taken = createObservable<readonly Shortcut[]>([]);
  /** Null where the system asks for no permission, and until it has answered. */
  readonly access = createObservable<Access | null>(null);
  readonly #parts: ShortcutRunnerParts;
  readonly #registry: Registry;
  /** Newest first. What arrives or goes during a preview does not move what is shown. */
  #choices: readonly Entry[] = [];
  /** Whether the paste shortcut was registered with a preview. */
  #hasPreview = false;
  #practice: (() => void) | null = null;
  /** What was marked as not to be recorded, until the message about it is gone. */
  #refused: { snapshot: ClipboardSnapshot; app: FrontApp | null } | null = null;
  #cancelHud: Unsubscribe = () => undefined;
  #hudCount = 0;
  readonly #stopAccess: Unsubscribe;
  #stopPreferences: Unsubscribe = () => undefined;

  constructor(parts: ShortcutRunnerParts) {
    this.#parts = parts;
    this.#registry = new Registry(parts.shortcuts.hotkeys);
    const stop = parts.shortcuts.access?.onGranted(() => void this.#onGranted());
    this.#stopAccess = stop ?? (() => undefined);
  }

  get keyboard(): Keyboard {
    return this.#parts.shortcuts.keyboard;
  }

  /** The person can change it in the settings of the system, which nobody tells. */
  async readAccess(): Promise<void> {
    const access = await this.#parts.shortcuts.access?.read();
    if (access) this.access.set(access);
  }

  async #onGranted() {
    await this.readAccess();
    this.#show({ kind: "allowed" });
  }

  async requestAccess(): Promise<void> {
    const { access } = this.#parts.shortcuts;
    if (!access) return;
    await access.request();
    const { list } = await access.read();
    this.#show({ kind: "howToAllow", list });
  }

  async openClipboardSettings(): Promise<void> {
    this.hideHud();
    await this.#parts.shortcuts.access?.openClipboardSettings();
  }

  async start(): Promise<void> {
    const { shortcuts, exceptions } = this.#parts.preferences.get();
    void this.readAccess();
    this.#parts.shortcuts.hotkeys.yieldTo(exceptions);
    this.#stopPreferences = this.#parts.preferences.subscribe(this.#followPreview);
    this.taken.set(await this.#register(shortcuts));
  }

  /** Also when the change could not be saved and goes back. */
  readonly #followPreview = async () => {
    const { pastePreview, shortcuts } = this.#parts.preferences.get();
    if (pastePreview !== this.#hasPreview) this.taken.set(await this.#register(shortcuts));
  };

  #register(shortcuts: Shortcuts): Promise<readonly Shortcut[]> {
    this.#hasPreview = this.#parts.preferences.get().pastePreview;
    // Nobody hears about the release of a shortcut that is replaced.
    this.preview.set(null);
    return this.#registry.register(shortcuts, {
      copy: { onPress: () => void this.copy() },
      paste: this.#hasPreview
        ? {
            onPress: () => this.#openPreview(),
            hold: { onArrow: this.#move, onRelease: this.#pastePreviewed },
          }
        : { onPress: () => void this.paste() },
      panel: { onPress: () => this.isPanelOpen.set(true) },
    });
  }

  async close(): Promise<void> {
    this.#stopAccess();
    this.#stopPreferences();
    this.preview.set(null);
    this.hideHud();
    this.isPanelOpen.set(false);
    await this.#registry.clear();
  }

  /** Keeps everything as it was when another app has one of the new ones. Returns that one. */
  async change(next: Shortcuts): Promise<{ taken: Shortcut } | null> {
    const before = this.#parts.preferences.get().shortcuts;
    const all = await this.#register(next);
    // One that did not work before either is no reason to refuse the others.
    const [taken] = all.filter((shortcut) =>
      ACTIONS.some((action) => isSame(next[action], shortcut) && !isSame(before[action], shortcut)),
    );
    if (taken) {
      this.taken.set(await this.#register(before));
      return { taken };
    }
    this.taken.set(all);
    await this.#parts.preferences.change({ shortcuts: next });
    return null;
  }

  async setExceptions(exceptions: readonly string[]): Promise<void> {
    this.#parts.shortcuts.hotkeys.yieldTo(exceptions);
    if (await this.#parts.preferences.change({ exceptions: [...exceptions] })) return;
    this.#parts.shortcuts.hotkeys.yieldTo(this.#parts.preferences.get().exceptions);
  }

  runningApps = () => this.#parts.shortcuts.apps.running();

  /** While this is on, the copy shortcut calls `onPress` instead if the app is in front. */
  practice(onPress: () => void): Unsubscribe {
    this.#practice = onPress;
    return () => {
      if (this.#practice === onPress) this.#practice = null;
    };
  }

  async copy(): Promise<void> {
    if (this.#practice && this.#parts.isInFront()) return this.#practice();
    const { selection, apps } = this.#parts.shortcuts;
    const app = await apps.inFront();
    if (app?.isElevated) return this.#show({ kind: "elevated" });
    const selected = await selection.read();
    if (selected.ok) return this.#send(selected.value, app, false);
    this.#show(selected.error === "empty" ? { kind: "nothing" } : answerTo(selected.error, false));
  }

  async sendOnce(): Promise<void> {
    if (this.#refused) await this.#send(this.#refused.snapshot, this.#refused.app, true);
  }

  async #send(snapshot: ClipboardSnapshot, app: FrontApp | null, allowProtected: boolean) {
    const { client, sending, isOnline } = this.#parts;
    const others = client.devices.get().filter(({ isSelf }) => !isSelf);
    if (others.length === 0) return this.#show({ kind: "alone" });
    const options = app ? { sourceApp: app.name, allowProtected } : { allowProtected };
    const shared = await sending.share(snapshot, options);
    if (!shared.ok) {
      const refused = shared.error === "protected";
      const kind = refused ? "protected" : shared.error === "empty" ? "nothing" : "notSent";
      this.#show({ kind });
      this.#refused = refused ? { snapshot, app } : null;
      return;
    }
    if (!isOnline.get()) return this.#show({ kind: "offline" });
    const devices = others.map(({ name }) => name);
    this.#show({ kind: "sent", devices, overlap: this.#newOverlap(app) });
  }

  /** Mentions a shared shortcut once for each app. */
  #newOverlap(app: FrontApp | null): string | null {
    const { preferences } = this.#parts;
    const { shortcuts, exceptions, overlapsShown } = preferences.get();
    if (!app || !overlapsOf(shortcuts.copy).includes(app.name)) return null;
    if (exceptions.includes(app.name) || overlapsShown.includes(app.name)) return null;
    void preferences.change({ overlapsShown: [...overlapsShown, app.name] });
    return app.name;
  }

  async yieldTo(app: string): Promise<void> {
    const { exceptions } = this.#parts.preferences.get();
    if (!exceptions.includes(app)) await this.setExceptions([...exceptions, app]);
    this.#show({ kind: "yielded", app });
  }

  /** Newest first. */
  get pasteable(): readonly Entry[] {
    return this.#parts.entries.get().filter(({ isAvailable }) => isAvailable);
  }

  #openPreview() {
    this.isPanelOpen.set(false);
    this.#choices = this.pasteable;
    if (this.#choices.length === 0) this.#show({ kind: "nothingToPaste" });
    else this.#choose(0);
  }

  /** To the right are older items. Stays where it is at both ends. */
  readonly #move = (arrow: HotkeyArrow) => {
    const current = this.preview.get();
    if (current) this.#choose(current.index + (arrow === "right" ? 1 : -1));
  };

  #choose(index: number) {
    const entry = this.#choices[index];
    if (!entry) return;
    const openedAt = this.preview.get()?.openedAt ?? this.#parts.ports.client.clock.now();
    this.preview.set({ entry, index, count: this.#choices.length, openedAt });
    if (entry.kind === "image" && entry.picture === null) void this.#findPicture(entry);
  }

  /** For a picture that came without a small one. */
  async #findPicture(entry: Entry) {
    const content = await this.#contentOf(entry);
    const file = content?.kind === "files" ? content.files[0] : undefined;
    const picture = file ? previewUrl(await previewOf(file)) : null;
    const current = this.preview.get();
    if (picture === null || current?.entry.id !== entry.id) return;
    this.preview.set({ ...current, entry: { ...current.entry, picture } });
  }

  readonly #pastePreviewed = (isSameApp: boolean) => {
    const current = this.preview.get();
    if (!current) return;
    this.preview.set(null);
    // The cursor that the person had in mind is not in front any more.
    if (!isSameApp) return this.#show({ kind: "notPasted" });
    void this.paste(current.entry.id, true);
  };

  /** The newest item unless it names one. The person has seen it already if it was previewed. */
  async paste(id?: string, wasPreviewed = false): Promise<void> {
    this.isPanelOpen.set(false);
    const { shortcuts } = this.#parts;
    const app = await shortcuts.apps.inFront();
    if (app?.isElevated) return this.#show({ kind: "elevated" });
    const { pasteable } = this;
    const entry = id === undefined ? pasteable[0] : pasteable.find((other) => other.id === id);
    if (!entry) return this.#show({ kind: "nothingToPaste" });
    const content = await this.#contentOf(entry);
    if (!content) return this.#show({ kind: "notPasted" });
    const replaced = await shortcuts.selection.replace(content);
    if (replaced.ok) return wasPreviewed ? undefined : this.#show({ kind: "pasted" });
    // The person can still paste it with the keys of the app.
    const isCopied = replaced.error === "not-allowed" && (await this.#copyInstead(content));
    const answer = answerTo(replaced.error, isCopied);
    this.#show(answer.kind === "unreadable" ? { kind: "notPasted" } : answer);
  }

  async #copyInstead(content: ClipboardContent): Promise<boolean> {
    const written = await this.#parts.ports.clipboard.write(content);
    return written.ok;
  }

  /** Null when it cannot be read any more. */
  async #contentOf({ id, kind, body }: Entry): Promise<ClipboardContent | null> {
    const { client, ports } = this.#parts;
    if (kind === "link") return { kind: "text", text: body };
    if (kind === "text") {
      const text = await client.readText(id);
      return text.ok ? { kind: "text", text: text.value } : null;
    }
    const item = client.items.get().find(({ itemId }) => itemId === id);
    const ref = item && "ref" in item.body ? item.body.ref : null;
    const file = ref === null ? null : await ports.client.files.open(ref);
    return file?.ok ? { kind: "files", files: [file.value] } : null;
  }

  closePanel = () => this.isPanelOpen.set(false);

  #show(message: HudMessage) {
    this.#refused = null;
    this.#hudCount += 1;
    this.hud.set({ message, id: this.#hudCount });
    this.releaseHud();
  }

  /** While the pointer or the focus is on it. */
  holdHud = () => this.#cancelHud();

  releaseHud = () => {
    this.#cancelHud();
    const current = this.hud.get();
    if (!current) return;
    const { clock } = this.#parts.ports.client;
    const duration = staysLonger(current.message) ? HUD_MS.long : HUD_MS.short;
    this.#cancelHud = clock.schedule(duration, this.hideHud);
  };

  hideHud = () => {
    this.#cancelHud();
    this.#refused = null;
    if (this.hud.get()) this.hud.set(null);
  };
}

function answerTo(error: Exclude<SelectionError, "empty">, isCopied: boolean): HudMessage {
  if (error === "not-allowed") return { kind: "notAllowed", isCopied };
  return { kind: error === "clipboard-blocked" ? "clipboardBlocked" : "unreadable" };
}

/** Holds the registered shortcuts. One change after the other, because the system answers late. */
class Registry {
  readonly #hotkeys: HotkeyPort;
  #held: Unsubscribe[] = [];
  #last: Promise<unknown> = Promise.resolve();

  constructor(hotkeys: HotkeyPort) {
    this.#hotkeys = hotkeys;
  }

  /** Replaces all of them. Returns the ones that did not work. */
  register(
    shortcuts: Shortcuts,
    handlers: Record<ShortcutAction, Handler>,
  ): Promise<readonly Shortcut[]> {
    return this.#queue(async () => {
      this.#release();
      const failed: Shortcut[] = [];
      for (const action of ACTIONS) {
        const shortcut = shortcuts[action];
        const { onPress, hold } = handlers[action];
        const accelerator = acceleratorOf(shortcut);
        const registered = await this.#hotkeys.register(accelerator, onPress, hold);
        if (registered.ok) this.#held.push(registered.value);
        else failed.push(shortcut);
      }
      return failed;
    });
  }

  clear(): Promise<void> {
    return this.#queue(async () => this.#release());
  }

  #release() {
    for (const release of this.#held) release();
    this.#held = [];
  }

  #queue<Value>(work: () => Promise<Value>): Promise<Value> {
    const done = this.#last.then(work);
    this.#last = done;
    return done;
  }
}
