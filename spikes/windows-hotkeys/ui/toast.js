const appWindow = window.__TAURI__.window.getCurrentWindow();
const text = {
  copied: "복사했어요",
  no_selection: "선택한 내용이 없어요. 복사할 내용을 먼저 선택하세요",
  empty_selection_line: "선택한 내용이 없어요. 복사할 내용을 먼저 선택하세요",
  private: "비밀번호로 표시된 내용이라 복사하지 않았어요",
  elevated: "관리자 권한으로 실행한 앱에서는 단축키를 쓸 수 없어요",
  pasted: "붙여넣었어요",
};
let timer;

window.__TAURI__.event.listen("engine", ({ payload }) => {
  if (payload.event !== "copy" && payload.event !== "paste") return;
  document.getElementById("message").textContent = text[payload.result] ?? payload.result;
  clearTimeout(timer);
  timer = setTimeout(() => appWindow.hide(), 1500);
});
