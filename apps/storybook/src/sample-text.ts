import { type Locale, translate } from "@sharely/i18n";

/** Example text for stories. Real product text belongs in `@sharely/i18n`. */
const ko = {
  send: "클립보드 보내기",
  sending: "보내는 중",
  addDevice: "기기 추가",
  details: "자세히 보기",
  remove: "연결 끊기",
  save: "저장",
  longAction: "이 기기에 받은 파일을 모두 다른 폴더로 옮기기",
  deviceName: "기기 이름",
  deviceNameValue: "거실 맥북",
  deviceNameHint: "다른 기기에 이 이름으로 보여요.",
  deviceNameError: "이미 쓰고 있는 이름이에요. 다른 이름을 입력해 주세요.",
  search: "검색",
  searchPlaceholder: "보낸 내용 찾기",
  connectTitle: "다른 기기를 연결하세요",
  connectBody: "QR 코드를 찍으면 바로 이어져요. 내용은 내 기기에서만 열 수 있어요.",
  cardTitle: "회의 링크와 메모",
  cardBody: "맥북에서 보냄, 방금 전",
  dialogTitle: "갤럭시의 연결을 끊을까요?",
  dialogBody: "이 기기는 더 이상 새 항목을 받지 않아요. 이미 받은 항목은 그대로 남아요.",
  renameTitle: "기기 이름 바꾸기",
  toastSent: "맥북 외 2대로 보냄",
  toastEmpty: "선택한 내용이 없어요",
  toastFailed: "파일을 보내지 못했어요",
  toastFailedBody: "인터넷 연결을 확인한 뒤 다시 시도해 주세요.",
  toastProgress: "시안.pdf 보내는 중",
  retry: "다시 시도",
  retryHint: "타임라인에서 실패한 항목을 눌러 다시 보낼 수 있어요",
};

const en: typeof ko = {
  send: "Send clipboard",
  sending: "Sending",
  addDevice: "Add device",
  details: "View details",
  remove: "Disconnect",
  save: "Save",
  longAction: "Move every file received on this device to another folder",
  deviceName: "Device name",
  deviceNameValue: "Living room MacBook",
  deviceNameHint: "Your other devices will show this name.",
  deviceNameError: "Another device already uses this name. Enter a different one.",
  search: "Search",
  searchPlaceholder: "Find something you sent",
  connectTitle: "Connect another device",
  connectBody: "Scan the QR code to link it. Only your devices can open what you share.",
  cardTitle: "Meeting link and notes",
  cardBody: "Sent from MacBook, just now",
  dialogTitle: "Disconnect the Galaxy?",
  dialogBody: "This device will stop receiving new items. Items it already has will stay.",
  renameTitle: "Rename device",
  toastSent: "Sent to MacBook and 2 more",
  toastEmpty: "Nothing is selected",
  toastFailed: "The file wasn't sent",
  toastFailedBody: "Check your internet connection and try again.",
  toastProgress: "Sending draft.pdf",
  retry: "Try again",
  retryHint: "Press the failed item in the timeline to send it again",
};

export function sampleText(globals: Record<string, unknown>) {
  const locale: Locale = globals.locale === "en" ? "en" : "ko";
  return {
    ...(locale === "en" ? en : ko),
    cancel: translate(locale, "common.cancel"),
    close: translate(locale, "common.close"),
  };
}
