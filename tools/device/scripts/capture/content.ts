/** Example content for the pictures. Made up: nothing in it belongs to a real person. */
export type CaptureLocale = "ko" | "en";
export type DeviceRole = "pc" | "mac" | "phone";

export interface CaptureContent {
  /** The computer or phone in the picture gets one of these too, instead of its real name. */
  names: Record<DeviceRole, string>;
  /** From the oldest to the newest. The first one is pinned. A `.png` is a real picture. */
  items: readonly ({ from: DeviceRole } & ({ text: string } | { file: string }))[];
}

const ko: CaptureContent = {
  names: { pc: "작업실 PC", mac: "MacBook Air", phone: "Galaxy S20+" },
  items: [
    { from: "mac", text: "손님용 Wi-Fi: sharely-guest" },
    { from: "mac", file: "12월 일정표.pdf" },
    { from: "phone", text: "서울시 마포구 월드컵북로 12, 3층" },
    { from: "mac", file: "표지 시안.png" },
    { from: "pc", text: "내일 회의는 오후 3시, 자료는 오전까지 공유 부탁드려요" },
  ],
};

const en: CaptureContent = {
  names: { pc: "Studio PC", mac: "MacBook Air", phone: "Galaxy S20+" },
  items: [
    { from: "mac", text: "Guest Wi-Fi: sharely-guest" },
    { from: "mac", file: "December schedule.pdf" },
    { from: "phone", text: "12 World Cup buk-ro, Mapo-gu, 3rd floor" },
    { from: "mac", file: "Cover draft.png" },
    { from: "pc", text: "Tomorrow’s meeting is at 3 pm, please share the slides before noon" },
  ],
};

export const captureContent: Record<CaptureLocale, CaptureContent> = { ko, en };
