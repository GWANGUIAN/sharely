import { err, ok } from "@sharely/core";
import type {
  FileDropPort,
  LifecyclePort,
  LinkTitlePort,
  NotificationPort,
  OpenError,
  OpenerPort,
  UpdateError,
  UpdaterPort,
} from "@sharely/platform";
import * as z from "zod/mini";
import { type Native, oneOf, run, system } from "../native/native.ts";
import { sourceOf } from "./files.ts";

const openFailure = oneOf<OpenError>(["missing", "unavailable"], "unavailable");
const ignored = oneOf(["unavailable"], "unavailable");

export const createLifecycle = (native: Native): LifecyclePort => ({
  subscribe: (listener) =>
    native.subscribe((event) => {
      if (event.type === "lifecycle") listener(event.event);
    }),
});

export const createOpener = (native: Native): OpenerPort => ({
  openLink: (url) => run(native, system({ do: "open-link", url }), openFailure),
  openFile: (ref) => run(native, system({ do: "open-file", ref }), openFailure),
});

export const createLinkTitles = (native: Native): LinkTitlePort => ({
  async titleOf(url, signal) {
    // Rust gives up by itself after a few seconds. Nobody waits for it once this is over.
    const aborted = new Promise<null>((resolve) => {
      if (signal.aborted) resolve(null);
      signal.addEventListener("abort", () => resolve(null), { once: true });
    });
    const request = { ...system({ do: "link-title", url }), answer: z.nullable(z.string()) };
    const title = native.call(request).then((found) => (found.ok ? found.value.value : null));
    return Promise.race([title, aborted]);
  },
});

const updateFailure = oneOf<UpdateError>(["unavailable", "invalid-signature"], "unavailable");

/** Rust downloads the new version and checks its signature. The page only decides when. */
export const createUpdater = (native: Native, current: string): UpdaterPort => ({
  way: "restart",
  current,
  async check() {
    const answer = z.nullable(z.object({ version: z.string() }));
    const found = await native.call({ ...system({ do: "update-check" }), answer });
    return found.ok ? ok(found.value.value) : err("unavailable");
  },
  download: () => run(native, system({ do: "update-download" }), updateFailure),
  install: () => run(native, system({ do: "update-install" }), updateFailure),
});

const notificationPermission = z.enum(["granted", "denied", "not-asked"]);

export function createNotifications(native: Native): NotificationPort {
  const ask = async (request: "notify-permission" | "notify-request") => {
    const answer = await native.call({
      ...system({ do: request }),
      answer: notificationPermission,
    });
    return answer.ok ? answer.value.value : "denied";
  };
  return {
    permission: () => ask("notify-permission"),
    requestPermission: () => ask("notify-request"),
    async show({ id, title, body }) {
      const shown = await run(native, system({ do: "notify", id, title, body }), ignored);
      return shown.ok ? ok(undefined) : err("denied");
    },
    async dismiss(id) {
      await run(native, system({ do: "notify-dismiss", id }), ignored);
    },
    onOpen: (listener) =>
      native.subscribe((event) => {
        if (event.type === "notification-opened") listener(event.id);
      }),
  };
}

export const createFileDrops = (native: Native): FileDropPort => ({
  subscribe: (listener) =>
    native.subscribe((event) => {
      if (event.type === "files-over") listener({ kind: "over" });
      if (event.type === "files-left") listener({ kind: "left" });
      if (event.type !== "files-dropped") return;
      const files = event.files.map((info) => sourceOf(native, info));
      listener({ kind: "dropped", files });
    }),
});
