import { hostname } from "node:os";
import { resolve } from "node:path";
import { createSpace, type Item, joinSpace, openClient, type SharelyClient } from "@sharely/client";
import type { Result } from "@sharely/core";
import type { LocalDevice } from "./device.ts";
import { until } from "./until.ts";

export interface Terminal {
  print(line: string): void;
  ask(question: string): Promise<string>;
  /** Resolves when the person ends the command. */
  stopped: Promise<void>;
}

export const HELP = `pnpm device create                 makes a space, asks for a registration key
pnpm device join                   joins a space, asks for the six digits or the link
pnpm device invite                 shows the codes for a new device
pnpm device send <text>
pnpm device send-file <path>
pnpm device listen                 stays connected and shows what happens
pnpm device list
pnpm device remove <item id>
pnpm device devices
pnpm device leave                  the last device ends the space

--as <name>        which virtual device, "default" unless given
--relay <address>  the real relay unless given, or for example http://localhost:8787`;

function unwrap<Value>(result: Result<Value, unknown>): Value {
  if (!result.ok) throw new Error(`did not work: ${String(result.error)}`);
  return result.value;
}

function describe({ itemId, direction, body, state }: Item): string {
  const progress = "transferred" in state ? ` ${state.phase} ${state.transferred}` : "";
  const reason = state.step === "failed" ? ` ${state.reason}` : "";
  const what =
    body.kind === "text"
      ? body.text
      : body.kind === "link"
        ? body.url
        : body.kind === "unknown"
          ? "made by a newer app"
          : `${body.name} (${body.size} bytes)${body.ref ? ` ${body.ref}` : ""}`;
  return `${itemId}  ${direction}  ${state.step}${progress}${reason}  ${what}`;
}

/** Fails when the client gives up, for example because this device was removed. */
const untilReady = (client: SharelyClient) =>
  until(client.connection, (state) => {
    if (state.step === "stopped" && state.reason !== "closed") throw new Error(state.reason);
    return state.step === "ready";
  });

async function untilSent(client: SharelyClient, itemId: string, terminal: Terminal) {
  const state = await until(client.items, (items) => {
    const item = items.find((each) => each.itemId === itemId);
    if (!item) throw new Error("the item is gone");
    return item.state.step === "sent" || item.state.step === "failed" ? item.state : null;
  });
  if (state.step === "failed") throw new Error(`not sent: ${state.reason}`);
  terminal.print(`sent ${itemId}`);
}

async function invite(client: SharelyClient, { print, ask }: Terminal) {
  const invitation = client.invite();
  const showing = await until(invitation.state, (state) => {
    if (state.step === "failed") throw new Error(`failed: ${state.reason}`);
    return state.step === "showing" && state;
  });
  print(`digits: ${showing.code}`);
  print(`link:   ${showing.link}`);
  const next = await until(invitation.state, (state) =>
    ["comparing", "added", "failed"].includes(state.step) ? state : null,
  );
  if (next.step === "comparing") {
    next.choices.forEach((pictures, index) => {
      print(`${index + 1}: ${pictures.join(" ")}`);
    });
    const answer = await ask(`Which one does "${next.guest.name}" show? (0 for none) `);
    await invitation.choose(next.choices[Number(answer) - 1] ?? null);
  }
  const end = await until(invitation.state, (state) => {
    if (state.step === "confirming") print("connected, now say so on the new device");
    return (state.step === "added" || state.step === "failed") && state;
  });
  if (end.step === "failed") throw new Error(`failed: ${end.reason}`);
  if (end.step === "added") print(`added ${end.guest.name} ${end.deviceId}`);
}

async function join(device: LocalDevice, name: string, { print, ask }: Terminal) {
  const from = await ask("Six digits or link: ");
  const joining = joinSpace(device.ports, { from, device: { name, kind: "windows" } });
  await until(joining.state, (state) => {
    if (state.step === "waiting" && state.pictures) {
      print(`pick this on the other device: ${state.pictures.join(" ")}`);
    }
    return state.step !== "connecting" && state.step !== "waiting";
  });
  if (joining.state.get().step === "confirming") {
    const answer = await ask("Does the other device say that it is connected? (y/n) ");
    await joining.confirm(answer.trim().toLowerCase() === "y");
  }
  await until(joining.state, (state) => {
    if (state.step === "failed") throw new Error(`failed: ${state.reason}`);
    return state.step === "joined";
  });
  print("joined");
}

async function listen(client: SharelyClient, { print, stopped }: Terminal) {
  const shown = new Map<string, string>();
  const show = () => {
    for (const item of client.items.get().toReversed()) {
      const line = describe(item);
      if (shown.get(item.itemId) !== line) print(line);
      shown.set(item.itemId, line);
    }
  };
  client.connection.subscribe(() => print(`-- ${client.connection.get().step}`));
  client.items.subscribe(show);
  show();
  await stopped;
}

async function withClient(
  command: string,
  value: string,
  client: SharelyClient,
  device: LocalDevice,
  terminal: Terminal,
) {
  const { print } = terminal;
  switch (command) {
    case "list":
      for (const item of client.items.get()) print(describe(item));
      return;
    case "listen":
      client.start();
      return listen(client, terminal);
  }
  client.start();
  await untilReady(client);
  switch (command) {
    case "invite":
      return invite(client, terminal);
    case "send":
      return untilSent(client, unwrap(await client.sendText(value)), terminal);
    case "send-file": {
      const file = unwrap(await device.ports.files.open(resolve(value)));
      return untilSent(client, unwrap(await client.sendFile(file)), terminal);
    }
    case "remove":
      unwrap(await client.remove(value));
      return;
    case "devices":
      for (const each of client.devices.get()) print(JSON.stringify(each));
      return;
    case "leave":
      unwrap(await client.leave());
      print("left");
  }
}

const WITH_VALUE = ["send", "send-file", "remove"];
const COMMANDS = ["invite", "listen", "list", "devices", "leave", ...WITH_VALUE];

export async function runCommand(
  [command = "", value = ""]: readonly string[],
  device: LocalDevice,
  terminal: Terminal,
  name = hostname(),
): Promise<void> {
  if (command === "create") {
    const registrationKey = (await terminal.ask("Registration key: ")).trim();
    const wanted = { registrationKey, device: { name, kind: "windows" } } as const;
    unwrap(await createSpace(device.ports, wanted));
    terminal.print("created");
    return;
  }
  if (command === "join") return join(device, name, terminal);
  if (!COMMANDS.includes(command) || (WITH_VALUE.includes(command) && value === "")) {
    throw new Error(HELP);
  }
  const client = unwrap(await openClient(device.ports));
  try {
    await withClient(command, value, client, device, terminal);
  } finally {
    client.close();
  }
}
