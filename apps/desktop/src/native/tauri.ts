import { createEmitter } from "@sharely/platform";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { type NativeEvent, parseNativeEvent } from "./events.ts";
import { createNative, type Native } from "./native.ts";

/** Resolves once no event can be missed any more. */
export async function connectNative(): Promise<Native> {
  const events = createEmitter<NativeEvent>();
  await listen("native", ({ payload }) => {
    const event = parseNativeEvent(payload);
    if (event) events.emit(event);
  });
  const send = async (command: string, bytes: Uint8Array<ArrayBuffer>) => {
    const answer: unknown = await invoke(command, bytes);
    if (answer instanceof ArrayBuffer) return new Uint8Array(answer);
    throw new Error(`no bytes from ${command}`);
  };
  return createNative(send, events.subscribe);
}
