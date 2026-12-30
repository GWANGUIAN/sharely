import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { safeFileName } from "@sharely/core";
import { HELP, runCommand } from "./commands.ts";
import { type LocalDevice, openDevice } from "./device.ts";
import { PRODUCTION, relayAt } from "./relay.ts";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    as: { type: "string", default: "default" },
    relay: { type: "string", default: PRODUCTION },
  },
});

const input = createInterface({ input: process.stdin, output: process.stdout });
let device: LocalDevice | null = null;
try {
  if (positionals.length === 0) throw new Error(HELP);
  const host = safeFileName(new URL(values.relay).host);
  const folder = join(homedir(), ".sharely", "devices", host, safeFileName(values.as));
  device = openDevice(folder, relayAt(values.relay), (problem) => {
    console.error("problem:", problem.kind === "unexpected" ? problem.error : problem);
  });
  const terminal = {
    print: (line: string) => console.log(line),
    ask: (question: string) => input.question(question),
    stopped: new Promise<void>((resolve) => input.once("SIGINT", resolve)),
  };
  await runCommand(positionals, device, terminal, values.as);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  input.close();
  device?.close();
}
