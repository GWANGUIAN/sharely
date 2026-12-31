import type { SendError, SharelyClient } from "@sharely/client";
import { decideShare, err, ok, type Result, type ShareTrigger, type Targets } from "@sharely/core";
import type {
  ClipboardContent,
  ClipboardSnapshot,
  FileSource,
  SharedIntake,
} from "@sharely/platform";
import type { ClipboardMemory } from "./clipboard-memory.ts";
import { previewOf } from "./image-preview.ts";
import { linkIn, maySeeTitle } from "./link.ts";
import type { Notify } from "./notice.ts";
import type { AppPorts } from "./ports.ts";
import type { PreferenceStore } from "./preferences.ts";
import { sourceOfFile, sourceOfImage } from "./web-file.ts";

export type ShareFailure = SendError | "protected" | "empty" | "repeat";

export interface ShareOptions {
  to?: Targets;
  sourceApp?: string;
  trigger?: ShareTrigger;
  /** The person chose "send this once". */
  allowProtected?: boolean;
}

/** Waiting longer for a title would feel like the link got stuck. */
const TITLE_MS = 1_500;

const failureText = {
  "too-large": "item.failedTooLarge",
  invalid: "send.invalid",
  "storage-full": "send.storageFull",
  "storage-unavailable": "send.storageUnavailable",
  empty: "compose.clipboardEmpty",
} as const;

export interface SendingParts {
  ports: AppPorts;
  client: SharelyClient;
  preferences: PreferenceStore;
  clipboard: ClipboardMemory;
  notify: Notify;
}

/** Everything that a person can send, from the screen, the clipboard or another app. */
export class Sending {
  readonly #parts: SendingParts;

  constructor(parts: SendingParts) {
    this.#parts = parts;
  }

  /** Text that was typed or pasted here. */
  async send(text: string, to: Targets): Promise<boolean> {
    return this.#tell(await this.#sendText(text, { to }));
  }

  /** Files that were dropped or pasted on the page. */
  sendWebFiles(files: readonly File[], to: Targets): Promise<void> {
    return this.sendFiles(files.map(sourceOfFile), to);
  }

  async sendFiles(files: readonly FileSource[], to: Targets): Promise<void> {
    for (const file of files) this.#tell(await this.#sendFile(file, { to }));
  }

  /** Call it directly from a click: browsers only show the window for choosing files then. */
  async pickFiles(to: Targets): Promise<void> {
    await this.sendFiles(await this.#parts.ports.client.files.pick(), to);
  }

  /** What another app handed over. */
  async take(intake: SharedIntake): Promise<void> {
    if (intake.kind === "text") {
      if (!(await this.send(intake.text, "all"))) return;
    } else await this.sendFiles(intake.files, "all");
  }

  /** For the button. Call it directly from a click, which browsers want for the clipboard. */
  async sendClipboard(to: Targets): Promise<void> {
    const { clipboard, notify } = this.#parts;
    const read = await clipboard.read();
    if (!read.ok) {
      const { clipboardAsks } = this.#parts.ports.capabilities;
      const denied = clipboardAsks ? "compose.clipboardNotPasted" : "compose.clipboardDenied";
      const reasons = {
        empty: "compose.clipboardEmpty",
        unsupported: "compose.clipboardUnsupported",
        denied,
      } as const;
      const reason = reasons[read.error];
      return notify({ say: (text) => text(reason) });
    }
    const shared = await this.share(read.value, { to });
    if (shared.ok || shared.error !== "protected") {
      this.#tell(shared);
      return;
    }
    notify({
      say: (text) => text("hud.protected"),
      action: {
        say: (text) => text("hud.sendOnce"),
        hint: (text) => text("hud.sendOnceHint"),
        run: async () => {
          this.#tell(await this.share(read.value, { to, allowProtected: true }));
        },
      },
    });
  }

  /** Sends what was copied or selected, unless it must not leave this device. */
  async share(
    { content, isProtected }: ClipboardSnapshot,
    options: ShareOptions = {},
  ): Promise<Result<void, ShareFailure>> {
    const { trigger = "manual", allowProtected = false } = options;
    const { clipboard, ports } = this.#parts;
    const text = comparable(content);
    const attempt = { text, trigger, isProtected, allowProtected };
    const decision = decideShare(attempt, clipboard.lastKnown);
    if (decision === "skip-empty") return err("empty");
    if (decision === "skip-protected") return err("protected");
    if (decision === "skip-repeat") return err("repeat");
    if (content.kind === "text") return this.#sendText(content.text, options);
    if (content.kind === "image") {
      return this.#sendFile(sourceOfImage(content, ports.client.clock.now()), options);
    }
    let failure: Result<void, SendError> | null = null;
    for (const file of content.files) {
      const sent = await this.#sendFile(file, options);
      if (!sent.ok) failure ??= sent;
    }
    return failure ?? ok(undefined);
  }

  /** Tries a failed item again, with another file if the first one is gone. */
  async retry(id: string): Promise<void> {
    this.#tellAction(await this.#parts.client.retry(id));
  }

  async chooseFile(id: string): Promise<void> {
    const { client, ports } = this.#parts;
    const [file] = await ports.client.files.pick();
    if (file) this.#tellAction(await client.retry(id, file));
  }

  async #sendText(
    text: string,
    { to = "all", sourceApp }: ShareOptions,
  ): Promise<Result<void, SendError>> {
    const { client } = this.#parts;
    const options = { targets: to, ...(sourceApp === undefined ? {} : { sourceApp }) };
    const url = linkIn(text);
    if (url) {
      const title = await this.#titleOf(url);
      const sent = await client.sendLink(url, { ...options, ...(title ? { title } : {}) });
      if (sent.ok || sent.error.startsWith("storage")) return withoutId(sent);
    }
    return withoutId(await client.sendText(text, options));
  }

  async #sendFile(
    file: FileSource,
    { to = "all", sourceApp }: ShareOptions,
  ): Promise<Result<void, SendError>> {
    const preview = await previewOf(file);
    return withoutId(
      await this.#parts.client.sendFile(file, {
        targets: to,
        ...(sourceApp === undefined ? {} : { sourceApp }),
        ...(preview ? { preview } : {}),
      }),
    );
  }

  /** Only this device ever asks the page. The others get the title with the link. */
  async #titleOf(url: string): Promise<string | null> {
    const { ports, preferences, client } = this.#parts;
    const { linkTitles } = ports;
    const mayAsk = linkTitles && preferences.get().linkTitles && maySeeTitle(url);
    if (!mayAsk || client.connection.get().step !== "ready") return null;
    const stop = new AbortController();
    let cancel: () => void = () => undefined;
    const tooLate = new Promise<null>((resolve) => {
      cancel = ports.client.clock.schedule(TITLE_MS, () => resolve(null));
    });
    const title = await Promise.race([linkTitles.titleOf(url, stop.signal), tooLate]);
    cancel();
    stop.abort();
    return title?.trim() || null;
  }

  #tell(result: Result<void, ShareFailure>): boolean {
    if (!result.ok && result.error !== "protected" && result.error !== "repeat") {
      const { error } = result;
      this.#parts.notify({ tone: "danger", say: (text) => text(failureText[error]) });
    }
    return result.ok;
  }

  #tellAction(result: Awaited<ReturnType<SharelyClient["retry"]>>) {
    if (result.ok) return;
    const { error } = result;
    const key = error === "not-possible" ? "item.notPossible" : failureText[error];
    this.#parts.notify({ tone: "danger", say: (text) => text(key) });
  }
}

/** Only text is compared with what was there before: nothing else is ever sent by itself. */
function comparable(content: ClipboardContent): string {
  switch (content.kind) {
    case "text":
      return content.text;
    case "image":
      return content.mime;
    case "files":
      return content.files.map(({ name }) => name).join("\n");
  }
}

const withoutId = (sent: Result<string, SendError>): Result<void, SendError> =>
  sent.ok ? ok(undefined) : sent;
