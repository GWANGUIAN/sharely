const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;
const appWindow = window.__TAURI__.window.getCurrentWindow();
const $ = (id) => document.getElementById(id);

const label = ({ ctrl, alt, shift, vk }) =>
  [ctrl && "Ctrl", alt && "Alt", shift && "Shift", String.fromCharCode(vk)]
    .filter(Boolean)
    .join("+");

function placeSnap() {
  const { x, y, width, height } = $("maximize").getBoundingClientRect();
  const physical = (value) => Math.round(value * window.devicePixelRatio);
  return invoke("place_snap", {
    x: physical(x),
    y: physical(y),
    width: physical(width),
    height: physical(height),
  });
}

function showConfig(config) {
  $("copy-key").textContent = label(config.copy);
  $("paste-key").textContent = label(config.paste);
  $("mode").value = config.mode;
  $("yield").value = config.yield_to.join(", ");
  const { ctrl, alt, shift } = config.copy;
  $("modifiers").value = [ctrl && "ctrl", alt && "alt", shift && "shift"].filter(Boolean).join(",");
}

$("minimize").addEventListener("click", () => appWindow.minimize());
$("maximize").addEventListener("click", () => appWindow.toggleMaximize());
$("close").addEventListener("click", () => appWindow.close());

$("apply").addEventListener("click", async () => {
  const held = $("modifiers").value.split(",");
  const shortcut = (vk) => ({
    ctrl: held.includes("ctrl"),
    alt: held.includes("alt"),
    shift: held.includes("shift"),
    win: false,
    vk: vk.charCodeAt(0),
  });
  const current = await invoke("config");
  const yieldTo = $("yield")
    .value.split(",")
    .map((name) => name.trim())
    .filter(Boolean);
  await invoke("engine", {
    command: { cmd: "configure", config: { ...current, mode: $("mode").value, yield_to: yieldTo } },
  });
  await invoke("engine", { command: { cmd: "bind", copy: shortcut("C"), paste: shortcut("V") } });
});

listen("engine", async ({ payload }) => {
  if (payload.event === "bound") showConfig(await invoke("config"));
  if (payload.event === "bind_failed") $("status").textContent = JSON.stringify(payload.error);
  if (payload.event === "bound") $("status").textContent = "저장했습니다";
  const line = document.createElement("li");
  line.textContent = [
    payload.event,
    payload.result,
    payload.target?.exe,
    payload.kind,
    payload.total_ms && `${payload.total_ms}ms`,
  ]
    .filter(Boolean)
    .join(" · ");
  $("log").prepend(line);
});

listen("snap", ({ payload }) => {
  $("maximize").dataset.snap = payload;
});

new ResizeObserver(placeSnap).observe(document.body);
invoke("config").then(showConfig);
