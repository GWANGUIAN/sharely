import { execFile, spawn } from "node:child_process";
import { EventEmitter, once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createInterface } from "node:readline";
import { promisify } from "node:util";

const run = promisify(execFile);
export const PACKAGE = "app.sharely.spike.clipboard";
export const token = (id) => `SPK${String(id).padStart(6, "0")}Q`;

/** A log of timed events that can be awaited, so nothing depends on a guessed delay. */
export class Events extends EventEmitter {
  all = [];

  add(event) {
    this.all.push({ time: Date.now(), ...event });
    this.emit("event");
  }

  mark() {
    return this.all.length;
  }

  since(mark) {
    return this.all.slice(mark);
  }

  /** Resolves to the first match after `mark`, or null when the time limit passes. */
  async find(mark, matches, limit = 2500) {
    const deadline = AbortSignal.timeout(limit);
    while (true) {
      const found = this.since(mark).find(matches);
      if (found) return found;
      try {
        await once(this, "event", { signal: deadline });
      } catch (error) {
        if (error.name === "AbortError") return null;
        throw error;
      }
    }
  }
}

export class Device {
  events = new Events();

  constructor(serial) {
    this.serial = serial;
  }

  async adb(...args) {
    const { stdout } = await run("adb", ["-s", this.serial, ...args], { maxBuffer: 1 << 26 });
    return stdout;
  }

  shell(command) {
    return this.adb("shell", command);
  }

  /** Follows the test app's log. Lines look like `read at=12 why=click result=marker:000001`. */
  async followLog() {
    this.log = spawn("adb", [
      ...["-s", this.serial, "logcat", "-T", "1", "-v", "raw", "-s", "SharelySpike:I"],
    ]);
    createInterface({ input: this.log.stdout }).on("line", (line) => {
      const [kind, ...pairs] = line.trim().split(" ");
      if (!pairs[0]?.startsWith("at=")) return;
      const fields = Object.fromEntries(pairs.map((pair) => pair.split(/=(.*)/s).slice(0, 2)));
      this.events.add({ source: "app", kind, ...fields });
    });
  }

  command(action, id = 0) {
    const extra = id ? `--es n ${String(id).padStart(6, "0")}` : "";
    return this.shell(
      `am broadcast --include-stopped-packages -n ${PACKAGE}/.CommandReceiver --es do ${action} ${extra}`,
    );
  }

  async keyboardShown() {
    return /mInputShown=true/.test(await this.shell("dumpsys input_method"));
  }

  /** Serves the page and lets it wait for the next token. */
  async servePage(port) {
    const page = await readFile(new URL("page.html", import.meta.url));
    let current = { id: 0, mode: "", token: "" };
    const waiting = new Set();
    this.server = createServer(async (request, response) => {
      const url = new URL(request.url, "http://localhost");
      if (url.pathname === "/next") {
        const answer = () => response.end(JSON.stringify(current));
        if (Number(url.searchParams.get("after")) === current.id) waiting.add(answer);
        else answer();
      } else if (url.pathname === "/report") {
        let body = "";
        for await (const chunk of request) body += chunk;
        this.events.add({ source: "page", ...JSON.parse(body) });
        response.end();
      } else if (url.pathname === "/") {
        response.setHeader("content-type", "text/html; charset=utf-8");
        response.end(page);
      } else {
        response.statusCode = 404;
        response.end();
      }
    }).listen(port);
    await this.adb("reverse", `tcp:${port}`, `tcp:${port}`);
    this.show = (mode, id) => {
      current = { id, mode, token: token(id) };
      for (const answer of waiting) answer();
      waiting.clear();
    };
  }

  /** Uses one reused tab of Chrome on the phone and the small page app on emulators. */
  openPage(port) {
    const target = this.serial.startsWith("emulator")
      ? "-S -n app.sharely.spike.source/.PageActivity"
      : "-a android.intent.action.VIEW --es com.android.browser.application_id sharely.spike com.android.chrome";
    return this.shell(`am start -d http://localhost:${port}/ ${target}`);
  }

  close() {
    this.log?.kill();
    this.server?.closeAllConnections();
    this.server?.close();
  }
}
