const standalone = navigator.standalone === true;
const context = standalone ? "home-screen" : "safari";
const log = document.querySelector("#log");
document.querySelector("#context").textContent = context;

async function report(test, result) {
  log.textContent = `${test}: ${JSON.stringify(result)}\n${log.textContent}`;
  await fetch("/report", { method: "POST", body: JSON.stringify({ test, context, result }) });
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** Markers are test text made here or by the measuring script, so reporting them is safe. */
const newMarker = (name) => `spike-${name}-${Math.random().toString(36).slice(2, 8)}`;
const reportable = (text) => (text.startsWith("spike-") ? text : `other(${text.length})`);

function openStore() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("spike", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("values");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function store(mode, run) {
  const database = await openStore();
  try {
    return await new Promise((resolve, reject) => {
      const request = run(database.transaction("values", mode).objectStore("values"));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    database.close();
  }
}

async function readStorage() {
  return {
    localStorage: localStorage.getItem("marker"),
    indexedDB: (await store("readonly", (values) => values.get("marker"))) ?? null,
    cookie: document.cookie.match(/(?:^|; )marker=([^;]*)/)?.[1] ?? null,
  };
}

/** Longer than the few seconds a tap stays valid. */
const AFTER_TAP_EXPIRES = 6000;

/** Fetched before the tap: share() must run while the tap is still valid. */
const icon = await (await fetch("/icon.png")).blob();

async function shareFile(file) {
  await navigator.share({ files: [file] });
  return { bytes: file.size };
}

const tests = {
  async "storage-write"() {
    const marker = newMarker(context);
    localStorage.setItem("marker", marker);
    await store("readwrite", (values) => values.put(marker, "marker"));
    // biome-ignore lint/suspicious/noDocumentCookie: Safari's cookie jar is what this measures.
    document.cookie = `marker=${marker}; max-age=86400; path=/`;
    return readStorage();
  },
  "storage-read": readStorage,
  async "clip-read"() {
    return reportable(await navigator.clipboard.readText());
  },
  async "clip-read-timer"() {
    await wait(AFTER_TAP_EXPIRES);
    return reportable(await navigator.clipboard.readText());
  },
  async "clip-write"() {
    const marker = newMarker("write");
    await navigator.clipboard.writeText(marker);
    return marker;
  },
  async "clip-write-timer"() {
    await wait(AFTER_TAP_EXPIRES);
    const marker = newMarker("timer");
    await navigator.clipboard.writeText(marker);
    return marker;
  },
  async "clip-write-fetch"() {
    await fetch("/vapid");
    const marker = newMarker("fetch");
    await navigator.clipboard.writeText(marker);
    return marker;
  },
  async "clip-write-promise"() {
    const marker = newMarker("promise");
    const blob = wait(2000).then(() => new Blob([marker], { type: "text/plain" }));
    await navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })]);
    return marker;
  },
  async "push-subscribe"() {
    if (!("Notification" in window) || !("PushManager" in window)) return "no-api";
    const permission = await Notification.requestPermission();
    if (permission !== "granted") return permission;
    const registration = await navigator.serviceWorker.ready;
    const old = await registration.pushManager.getSubscription();
    await old?.unsubscribe();
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: await (await fetch("/vapid")).text(),
    });
    const { ok } = await fetch("/subscribe", {
      method: "POST",
      body: JSON.stringify(subscription),
    });
    return { permission, host: new URL(subscription.endpoint).host, saved: ok };
  },
  async "push-send"() {
    const response = await fetch("/push", { method: "POST" });
    return `${response.status} ${await response.text()}`;
  },
  async "share-text"() {
    await navigator.share({ text: "spike-share-text" });
    return "shared";
  },
  "share-image": () => shareFile(new File([icon], "spike.png", { type: "image/png" })),
  "share-file": () =>
    shareFile(new File([new Uint8Array(1_000_000)], "spike.pdf", { type: "application/pdf" })),
};

for (const button of document.querySelectorAll("[data-test]")) {
  const { test } = button.dataset;
  button.addEventListener("click", async () => {
    try {
      await report(test, { ok: await tests[test]() });
    } catch (error) {
      await report(test, { error: error.name });
    }
  });
}

await navigator.serviceWorker.register("/sw.js");
navigator.serviceWorker.addEventListener("message", ({ data }) => {
  history.replaceState(null, "", data);
  report("opened-from-notification", data);
});
await report("load", { path: location.pathname + location.search, storage: await readStorage() });

try {
  await navigator.clipboard.readText();
  await report("clip-read-on-load", { ok: true });
} catch (error) {
  await report("clip-read-on-load", { error: error.name });
}
