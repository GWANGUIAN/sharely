const state = document.querySelector("#state");
await navigator.serviceWorker.register("/sw.js");

document.querySelector("#subscribe").addEventListener("click", async () => {
  try {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") throw new Error(permission);
    const registration = await navigator.serviceWorker.ready;
    const old = await registration.pushManager.getSubscription();
    await old?.unsubscribe();
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: await (await fetch("/key")).text(),
    });
    await fetch("/subscribe", { method: "POST", body: JSON.stringify(subscription) });
    state.textContent = "켜짐. 이제 이 탭을 닫아도 됩니다.";
  } catch (error) {
    state.textContent = `안 됨: ${error.message}`;
  }
});
