import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createNative, type Native } from "../src/native/native.ts";

const RUST = join(import.meta.dirname, "..", "src-tauri");

/** Compiles the program that answers like the app, and returns where it is. */
export function buildBridge(): string {
  const args = ["build", "--quiet", "--example", "bridge", "--message-format", "json"];
  const output = execFileSync("cargo", args, { cwd: RUST, encoding: "utf8", maxBuffer: 1e9 });
  for (const line of output.split("\n").filter(Boolean)) {
    const message: { executable?: string | null; target?: { name: string } } = JSON.parse(line);
    if (message.target?.name === "bridge" && message.executable) return message.executable;
  }
  throw new Error("cargo did not say where the bridge is");
}

/** The Rust part with folders of its own. `open` starts it again, as if the app had restarted. */
export function createBridge(program: string) {
  const folder = mkdtempSync(join(tmpdir(), "sharely-desktop-"));
  let running: ChildProcess | null = null;
  const stop = async () => {
    const child = running;
    running = null;
    if (!child || child.exitCode !== null) return;
    const ended = new Promise((resolve) => child.once("exit", resolve));
    child.stdin?.end();
    await ended;
  };
  return {
    async open(): Promise<Native> {
      await stop();
      const child = spawn(program, [join(folder, "data"), join(folder, "downloads")], {
        stdio: ["pipe", "pipe", "inherit"],
      });
      running = child;
      return createNative(
        async (command, bytes) => {
          if (command !== "data") throw new Error("the bridge has no system");
          return ask(child, bytes);
        },
        () => () => undefined,
      );
    },
    async remove() {
      await stop();
      rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
    },
  };
}

type Bytes = Uint8Array<ArrayBuffer>;
const waiting = new WeakMap<ChildProcess, ((answer: Bytes) => void)[]>();

/** Answers come in the order of the requests. */
function ask(child: ChildProcess, request: Bytes): Promise<Bytes> {
  const queue = waiting.get(child) ?? listen(child);
  return new Promise((resolve, reject) => {
    queue.push(resolve);
    child.once("exit", () => reject(new Error("the bridge has ended")));
    child.setMaxListeners(0);
    const length = Buffer.alloc(4);
    length.writeUInt32LE(request.length);
    child.stdin?.write(length);
    child.stdin?.write(request);
  });
}

function listen(child: ChildProcess) {
  const queue: ((answer: Bytes) => void)[] = [];
  waiting.set(child, queue);
  let chunks: Buffer[] = [];
  let size = 0;
  child.stdout?.on("data", (chunk: Buffer) => {
    chunks.push(chunk);
    size += chunk.length;
    while (size >= 4) {
      const all = Buffer.concat(chunks);
      const end = 4 + all.readUInt32LE(0);
      chunks = [all];
      if (size < end) return;
      queue.shift()?.(new Uint8Array(all.subarray(4, end)));
      chunks = [all.subarray(end)];
      size -= end;
    }
  });
  return queue;
}
