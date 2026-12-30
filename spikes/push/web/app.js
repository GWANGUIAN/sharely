const state = document.querySelector("#state");

const report = (path, body) => fetch(path, { method: "POST", body: JSON.stringify(body) });

async function subscribe() {
  try {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") throw new Error(`permission: ${permission}`);
    const registration = await navigator.serviceWorker.ready;
    const old = await registration.pushManager.getSubscription();
    await old?.unsubscribe();
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: await (await fetch("/key")).text(),
    });
    await report("/subscribe", subscription);
    state.textContent = "켜짐. 이제 이 탭을 닫아도 됩니다.";
  } catch (error) {
    state.textContent = `안 됨: ${error.message}`;
    await report("/failed", { reason: `${error.name}: ${error.message}` });
  }
}

await navigator.serviceWorker.register("/sw.js");
document.querySelector("#subscribe").addEventListener("click", subscribe);
await report("/opened", { permission: Notification.permission });
if (Notification.permission === "granted") await subscribe();
