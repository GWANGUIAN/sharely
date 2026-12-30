const appWindow = window.__TAURI__.window.getCurrentWindow();
const search = document.getElementById("search");

window.__TAURI__.event.listen("panel", () => search.focus());
addEventListener("keydown", (event) => {
  if (event.key === "Enter") window.__TAURI__.core.invoke("choose_from_panel");
  if (event.key === "Escape") appWindow.hide();
});
