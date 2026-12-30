import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { systemClock } from "@sharely/platform";
import { FAKE_REGISTRATION_KEY, FakeRelay } from "@sharely/testing";
import { expect, onTestFinished, test } from "vitest";
import { runCommand } from "../src/commands.ts";
import { openDevice } from "../src/device.ts";

async function createDevices() {
  const folder = await mkdtemp(join(tmpdir(), "sharely-commands-"));
  onTestFinished(() => rm(folder, { recursive: true }));
  const relay = new FakeRelay({ clock: systemClock });
  /** Runs one command as its own start of the app would. `onLine` returns an answer or nothing. */
  const run = async (
    name: string,
    args: readonly string[],
    {
      answer = async () => "",
      onLine = () => undefined,
      stopped = Promise.resolve(),
    }: {
      answer?: (question: string) => Promise<string>;
      onLine?: (line: string) => void;
      stopped?: Promise<void>;
    } = {},
  ) => {
    const lines: string[] = [];
    const ports = { transport: relay, audience: relay.audience };
    const device = openDevice(join(folder, name), ports, (problem) => {
      throw new Error(JSON.stringify(problem));
    });
    const print = (line: string) => {
      lines.push(line);
      onLine(line);
    };
    try {
      await runCommand(args, device, { print, ask: answer, stopped }, name);
    } finally {
      device.close();
    }
    return lines;
  };
  return { folder, relay, run };
}

test("two virtual devices meet by six digits and exchange a text and a file", async () => {
  const { folder, relay, run } = await createDevices();
  await run("pc", ["create"], { answer: async () => FAKE_REGISTRATION_KEY });

  const digits = Promise.withResolvers<string>();
  const pictures = Promise.withResolvers<string>();
  const connected = Promise.withResolvers<string>();
  const choices: string[] = [];
  const inviting = run("pc", ["invite"], {
    onLine(line) {
      if (line.startsWith("digits: ")) digits.resolve(line.slice(8));
      else if (/^\d: /.test(line)) choices.push(line.slice(3));
      else if (line.startsWith("connected")) connected.resolve("y");
    },
    answer: async () => String(choices.indexOf(await pictures.promise) + 1),
  });
  const joining = run("phone", ["join"], {
    onLine(line) {
      if (line.startsWith("pick this")) pictures.resolve(line.split(": ")[1] ?? "");
    },
    answer: (question) => (question.startsWith("Six") ? digits.promise : connected.promise),
  });
  expect((await joining).at(-1)).toBe("joined");
  expect((await inviting).at(-1)).toMatch(/^added phone /);

  const path = join(folder, "note.bin");
  await writeFile(path, "content");
  await run("pc", ["send", "hello"]);
  await run("pc", ["send-file", path]);
  const got = Promise.withResolvers<void>();
  const files: string[] = [];
  await run("phone", ["listen"], {
    stopped: got.promise,
    onLine(line) {
      const [, file] = /received {2}received {2}note\.bin \(7 bytes\) (.+)$/.exec(line) ?? [];
      if (file) files.push(file);
      if (file) got.resolve();
    },
  });
  expect(await readFile(files[0] ?? "", "utf8")).toBe("content");
  const list = await run("phone", ["list"]);
  expect(list).toHaveLength(2);
  expect(list.some((line) => line.endsWith("  hello"))).toBe(true);

  await run("phone", ["leave"]);
  await run("pc", ["leave"]);
  expect(relay.spaces.size).toBe(0);
});

test("explains itself when the command is unknown or has no value", async () => {
  const { run } = await createDevices();
  await expect(run("pc", ["dance"])).rejects.toThrow("pnpm device create");
  await expect(run("pc", ["send"])).rejects.toThrow("pnpm device create");
  await expect(run("pc", ["list"])).rejects.toThrow("no-space");
});
