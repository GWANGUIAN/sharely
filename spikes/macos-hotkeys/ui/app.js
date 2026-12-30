const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;
const byId = (id) => document.getElementById(id);

function show(status) {
  const permission = status.trusted ? "켜짐" : "꺼짐";
  const secure = status.secure_input ? " · 보안 입력 중" : "";
  byId("status").textContent = `손쉬운 사용 권한: ${permission}${secure} · 빌드 ${status.build}`;
}

listen("status", (event) => show(event.payload));
listen("report", (event) => {
  const { outcome, total_ms } = event.payload;
  byId("result").textContent = `${outcome} · ${total_ms}ms`;
});
byId("request").addEventListener("click", () => invoke("request"));
byId("settings").addEventListener("click", () => invoke("open_settings"));
invoke("current").then(show);
