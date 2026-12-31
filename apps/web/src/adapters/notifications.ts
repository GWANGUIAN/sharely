import { err, ok } from "@sharely/core";
import type { NotificationPermission, NotificationPort } from "@sharely/platform";

const permissions = {
  default: "not-asked",
  granted: "granted",
  denied: "denied",
} as const satisfies Record<globalThis.NotificationPermission, NotificationPermission>;

/**
 * The service worker shows what a push brings. This is only for the page, and for the permission.
 * What a pressed notification was about never arrives (WebKit 268797): the app offers the newest
 * item instead, see `Space.offeredId`.
 */
export function createNotifications(
  registration: Promise<ServiceWorkerRegistration | null>,
): NotificationPort {
  return {
    permission: async () => permissions[Notification.permission],
    requestPermission: async () => permissions[await Notification.requestPermission()],
    async show({ id, title, body }) {
      const worker = await registration;
      if (!worker || Notification.permission !== "granted") return err("denied");
      await worker.showNotification(title, { tag: id, body });
      return ok(undefined);
    },
    dismiss: async (id) => close(await registration, id),
    onOpen: () => () => undefined,
  };
}

async function close(worker: ServiceWorkerRegistration | null, tag?: string) {
  const shown = (await worker?.getNotifications(tag === undefined ? {} : { tag })) ?? [];
  for (const notification of shown) notification.close();
}

/** The person sees the app now, so nothing has to say that something arrived. */
export const closeNotifications = (worker: ServiceWorkerRegistration | null) => close(worker);
