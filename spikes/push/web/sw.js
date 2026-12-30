self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  const at = Date.now();
  const data = event.data?.text() ?? "";
  // Browsers take the permission away from pages that show nothing.
  const shown = self.registration.showNotification("Sharely push test", { tag: "items" });
  const report = fetch("/arrived", { method: "POST", body: JSON.stringify({ at, data }) });
  event.waitUntil(Promise.all([shown, report]));
});
