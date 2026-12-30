import type { Delivery, EntryKind } from "@sharely/features";
import type { Locale } from "@sharely/i18n";
import type { DeviceKind, WorldItem } from "./world.ts";

/** Example content. Not product text. */
export type Scene = "first" | "empty" | "few" | "states" | "many";
export const scenes: readonly Scene[] = ["first", "empty", "few", "states", "many"];

const ko = {
  clipboard: "서울시 마포구 월드컵북로 12, 3층",
  note: "내일 회의는 오후 3시, 자료는 오전까지 공유 부탁드려요",
  wifi: "손님용 Wi-Fi: sharely-guest",
  long: "안녕하세요. 지난주에 말씀드린 일정표를 다시 정리했습니다. 첫째 주에는 화면 설계를 마치고, 둘째 주부터 연결 기능을 시험합니다. 확인하시고 바꿀 부분이 있으면 편하게 알려 주세요.",
  photo: "회의실 화이트보드.jpg",
  draft: "시안 최종.pdf",
  video: "제품 소개 영상.mp4",
  huge: "전체 백업.zip",
  lost: "견적서.xlsx",
  old: "지난 분기 보고서.pdf",
  many: ["주문 번호", "회의 메모", "인증 문서 초안", "장보기 목록", "번역할 문장"],
};
const en: typeof ko = {
  clipboard: "12 World Cup buk-ro, Mapo-gu, 3rd floor",
  note: "Tomorrow’s meeting is at 3 pm, please share the slides before noon",
  wifi: "Guest Wi-Fi: sharely-guest",
  long: "Hello, I went over the schedule we talked about last week. We finish the screens in the first week and start testing connections in the second. Have a look and tell me if anything should change.",
  photo: "Meeting room whiteboard.jpg",
  draft: "Final draft.pdf",
  video: "Product introduction.mp4",
  huge: "Full backup.zip",
  lost: "Quote.xlsx",
  old: "Last quarter report.pdf",
  many: ["Order number", "Meeting note", "First draft", "Shopping list", "Sentence to translate"],
};

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const demoClipboard = (locale: Locale) => (locale === "en" ? en : ko).clipboard;

export function sceneItems(scene: Scene, locale: Locale): WorldItem[] {
  if (scene === "first" || scene === "empty") return [];
  const words = locale === "en" ? en : ko;
  const now = Date.now();
  const item = (
    id: string,
    from: DeviceKind,
    kind: EntryKind,
    body: string,
    age: number,
    change: Partial<WorldItem> = {},
  ): WorldItem => ({
    id,
    from,
    kind,
    body,
    at: now - age,
    pinned: false,
    delivery: { state: "sent", pending: [] },
    receivers: receiversOf(from, { state: "received" }),
    ...change,
  });

  const few = [
    item("note", "mac", "text", words.note, 20_000),
    item("photo", "galaxy", "image", words.photo, 6 * MINUTE, { size: 2_400_000 }),
    item("link", "windows", "link", "https://example.com/meeting/2026-12", 35 * MINUTE),
    item("long", "mac", "text", words.long, DAY + HOUR),
    item("wifi", "windows", "text", words.wifi, 3 * DAY, { pinned: true }),
  ];
  if (scene === "few") return few;

  if (scene === "states") {
    const file = (
      id: string,
      from: DeviceKind,
      body: string,
      size: number,
      delivery: Delivery,
      received: Delivery | null,
    ) =>
      item(id, from, "file", body, 2 * MINUTE, {
        size,
        delivery,
        receivers: received ? receiversOf(from, received) : {},
      });
    const sent: Delivery = { state: "sent", pending: [] };
    return [
      file(
        "sending",
        "windows",
        words.draft,
        48_300_000,
        { state: "moving", percent: 36, secondsLeft: 8, paused: true },
        null,
      ),
      file("offered", "mac", words.video, 312_000_000, sent, { state: "offered" }),
      file(
        "cut",
        "windows",
        words.photo,
        9_100_000,
        { state: "failed", reason: "connection" },
        null,
      ),
      file(
        "huge",
        "windows",
        words.huge,
        2_100_000_000,
        { state: "failed", reason: "tooLarge" },
        null,
      ),
      file("lost", "windows", words.lost, 88_000, { state: "failed", reason: "missing" }, null),
      item("asleep", "windows", "text", words.note, 5 * MINUTE, {
        delivery: { state: "sent", pending: ["MacBook Air"] },
      }),
      {
        ...file("old", "mac", words.old, 5_200_000, sent, { state: "expired" }),
        at: now - 2 * DAY,
      },
      {
        ...file("oldMine", "windows", words.old, 5_200_000, { state: "expired" }, null),
        at: now - 2 * DAY,
      },
      ...few,
    ];
  }

  const senders: DeviceKind[] = ["mac", "galaxy", "windows"];
  return Array.from({ length: 1000 }, (_, index) => {
    const from = senders[index % senders.length] ?? "mac";
    const age = index * 47 * MINUTE;
    if (index % 9 === 4) {
      return item(`many-${index}`, from, "link", `https://example.com/${index + 1}`, age);
    }
    if (index % 13 === 6) {
      return item(`many-${index}`, from, "file", `${words.many[1]} ${index + 1}.pdf`, age, {
        size: 40_000 + index * 9_000,
      });
    }
    const body = `${words.many[index % words.many.length]} ${index + 1}`;
    return item(`many-${index}`, from, "text", body, age, { pinned: index % 200 === 50 });
  });
}

function receiversOf(from: DeviceKind, delivery: Delivery): WorldItem["receivers"] {
  const all: WorldItem["receivers"] = { windows: delivery, mac: delivery, galaxy: delivery };
  delete all[from];
  return all;
}
