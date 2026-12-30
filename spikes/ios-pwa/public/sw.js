const report = (test, result) =>
  fetch("/report", {
    method: "POST",
    body: JSON.stringify({ test, context: "service-worker", result }),
  });

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  event.waitUntil(
    Promise.all([
      self.registration.showNotification("Spike", { body: "New item", data: { item: "42" } }),
      report("push-received", "ok"),
    ]),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = `/?item=${event.notification.data.item}`;
  event.waitUntil(
    (async () => {
      const [open] = await self.clients.matchAll({ type: "window" });
      await report("notification-click", open ? "app-open" : "app-closed");
      if (!open) return self.clients.openWindow(target);
      await open.focus();
      open.postMessage(target);
    })(),
  );
});
