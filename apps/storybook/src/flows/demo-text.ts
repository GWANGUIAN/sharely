import type { Locale } from "@sharely/i18n";

/** Words of the test stage. They are not part of the product, so they stay out of `@sharely/i18n`. */
const ko = {
  stage: "시연 도구",
  key: "시연용 등록키",
  copyKey: "등록키 복사",
  offline: "인터넷 끊기",
  camera: "카메라 권한 거부",
  expire: "코드 시간 지나게 하기",
  reset: "처음부터",
  scan: "시연: QR이 카메라에 들어옴",
  noQr: "시연: 다른 기기에 아직 QR이 없어요",
  install: "시연: 설치하고 홈 화면에서 열기",
  lock: "폰 화면 잠그기",
  lockEmpty: "PC에서 보내면 여기에 알림이 와요",
  unlock: "시연: 잠금 풀기",
  systemPaste: "시연: iOS가 묻는 ‘붙여넣기’",
  fileOpened: "시연: 여기서 파일이나 링크가 열려요",
  opened: "시연: 여기서 다운로드나 앱 열기가 시작돼요",
};
const en: typeof ko = {
  stage: "Test controls",
  key: "Test registration key",
  copyKey: "Copy key",
  offline: "Turn internet off",
  camera: "Deny camera access",
  expire: "Let the code expire",
  reset: "Start over",
  scan: "Test: the camera sees the QR code",
  noQr: "Test: the other device shows no QR code yet",
  install: "Test: install and open from Home Screen",
  lock: "Lock the phone",
  lockEmpty: "Send something from the PC to get a notification here",
  unlock: "Test: unlock",
  systemPaste: "Test: the “Paste” question from iOS",
  fileOpened: "Test: the file or link would open here",
  opened: "Test: the download or the app would start here",
};

export const demoText = (locale: Locale) => (locale === "en" ? en : ko);
export const localeOf = (globals: Record<string, unknown>): Locale =>
  globals.locale === "en" ? "en" : "ko";
