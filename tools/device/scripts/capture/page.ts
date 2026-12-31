import { setTimeout as sleep } from "node:timers/promises";

const WAIT_MS = 30_000;
const PAUSE_MS = 100;

interface Target {
  type: string;
  url: string;
  webSocketDebuggerUrl: string;
}

interface Reply {
  id?: number;
  result?: Record<string, unknown>;
  error?: { message: string };
}

/** The page of a running app, over the remote control that every Chromium webview has. */
export class AppPage {
  readonly #address: string;
  readonly #waiting = new Map<number, (reply: Reply | null) => void>();
  #socket: WebSocket | null = null;
  #lastId = 0;

  private constructor(address: string) {
    this.#address = address;
  }

  /** Waits for the main page of the app behind `port`, up to `limitMs`. */
  static async open(port: number, limitMs: number, isAlive = () => true): Promise<AppPage> {
    for (const end = Date.now() + limitMs; Date.now() < end && isAlive(); await sleep(500)) {
      const targets = await fetch(`http://127.0.0.1:${port}/json`).then(
        async (response) => (await response.json()) as Target[],
        () => [], // Not started yet.
      );
      const main = targets.find(({ type, url }) => {
        return type === "page" && /^\/(index\.html)?$/.test(new URL(url).pathname);
      });
      if (main) return new AppPage(main.webSocketDebuggerUrl);
    }
    throw new Error("the app did not start");
  }

  async #connect(): Promise<WebSocket> {
    if (this.#socket?.readyState === WebSocket.OPEN) return this.#socket;
    const socket = new WebSocket(this.#address);
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true });
      socket.addEventListener("error", () => reject(new Error("the app is gone")), { once: true });
    });
    socket.addEventListener("message", ({ data }) => {
      const reply: Reply = JSON.parse(String(data));
      if (reply.id === undefined) return;
      this.#waiting.get(reply.id)?.(reply);
      this.#waiting.delete(reply.id);
    });
    socket.addEventListener("close", () => {
      for (const answer of this.#waiting.values()) answer(null);
      this.#waiting.clear();
    });
    this.#socket = socket;
    return socket;
  }

  /** The connection to a phone sometimes ends without a reason. Then this asks once more. */
  async send(method: string, params: object = {}): Promise<Record<string, unknown>> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const socket = await this.#connect();
      const id = ++this.#lastId;
      const reply = await new Promise<Reply | null>((resolve) => {
        this.#waiting.set(id, resolve);
        socket.send(JSON.stringify({ id, method, params }));
      });
      if (reply?.error) throw new Error(`${method}: ${reply.error.message}`);
      if (reply) return reply.result ?? {};
    }
    throw new Error(`${method}: the app does not answer`);
  }

  /** Runs a function in the page. It cannot use anything from outside but its arguments. */
  async run<Args extends unknown[], Value>(
    work: (...args: Args) => Value,
    ...args: Args
  ): Promise<Awaited<Value>> {
    const { result, exceptionDetails } = (await this.send("Runtime.evaluate", {
      expression: `(${work})(...${JSON.stringify(args)})`,
      awaitPromise: true,
      returnByValue: true,
    })) as { result: { value: Awaited<Value> }; exceptionDetails?: { text: string } };
    if (exceptionDetails) throw new Error(`in the page: ${exceptionDetails.text}`);
    return result.value;
  }

  /** Repeats `work` in the page until it returns something. */
  async until<Args extends unknown[], Value>(
    what: string,
    work: (...args: Args) => Value,
    ...args: Args
  ): Promise<Exclude<Awaited<Value>, false | null | undefined>> {
    for (const end = Date.now() + WAIT_MS; Date.now() < end; await sleep(PAUSE_MS)) {
      const value = await this.run(work, ...args);
      if (value) return value as Exclude<typeof value, false | null | undefined>;
    }
    throw new Error(`the page never had: ${what}`);
  }

  /** Presses a button, or the entry of a menu, by the name that a screen reader says. */
  press(name: string) {
    return this.until(
      name,
      (wanted) => {
        const all = document.querySelectorAll<HTMLElement>("button, [role=menuitem]");
        const found = [...all].find((element) => {
          return (element.getAttribute("aria-label") ?? element.textContent)?.trim() === wanted;
        });
        if (!found) return false;
        // Menus open with the first, everything else reacts to the second.
        if (found.ariaHasPopup === "menu") {
          found.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
        } else found.click();
        return true;
      },
      name,
    );
  }

  /** Writes into a field and presses Enter. */
  async enter(selector: string, value: string) {
    await this.until(
      selector,
      (wanted, text) => {
        const field = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(wanted);
        if (!field) return false;
        // React only hears of values that did not come from itself.
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")?.set?.call(
          field,
          text,
        );
        field.dispatchEvent(new Event("input", { bubbles: true }));
        field.focus();
        return true;
      },
      selector,
      value,
    );
    const key = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" };
    await this.send("Input.dispatchKeyEvent", { type: "keyDown", ...key });
    await this.send("Input.dispatchKeyEvent", { type: "keyUp", ...key });
  }

  /** What the page shows, as a PNG. */
  async picture(): Promise<Buffer> {
    const { data } = await this.send("Page.captureScreenshot", { format: "png" });
    return Buffer.from(String(data), "base64");
  }

  close() {
    this.#socket?.close();
  }
}
