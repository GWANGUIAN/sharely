import { openClient, type SharelyClient } from "@sharely/client";
import type { DeviceKind } from "@sharely/core";
import type { Locale } from "@sharely/i18n";
import type { FileSource } from "@sharely/platform";
import { type DemoClock, until } from "./demo-clock.ts";
import { type DemoDevice, type Pace, WATCHABLE } from "./demo-device.ts";
import { createDemoFile, createDemoPhoto } from "./demo-files.ts";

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
  old: "지난 분기 보고서.pdf",
  lost: "견적서.xlsx",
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
  old: "Last quarter report.pdf",
  lost: "Quote.xlsx",
  many: ["Order number", "Meeting note", "First draft", "Shopping list", "Sentence to translate"],
};

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MB = 1_000_000;

export const demoClipboard = (locale: Locale) => (locale === "en" ? en : ko).clipboard;

export interface SceneParts {
  scene: Scene;
  locale: Locale;
  clock: DemoClock;
  pace: Pace;
  deviceOf: (kind: DeviceKind) => DemoDevice;
}

type Send = (
  from: DeviceKind,
  age: number,
  content: string | FileSource,
  preview?: string,
) => Promise<string>;

/** Sends the items of a scene the way people would have, from the oldest to the newest. */
export async function fillScene({
  scene,
  locale,
  clock,
  pace,
  deviceOf,
}: SceneParts): Promise<void> {
  if (scene === "first" || scene === "empty") return;
  const words = locale === "en" ? en : ko;
  const clients = new Map<DeviceKind, SharelyClient>();
  const clientOf = (kind: DeviceKind) => {
    const client = clients.get(kind);
    if (!client) throw new Error(`${kind} is not in the space`);
    return client;
  };
  clock.setAge(7 * DAY - HOUR);
  for (const kind of ["windows", "macos", "android"] as const) {
    const opened = await openClient(deviceOf(kind).ports.client);
    if (!opened.ok) throw new Error(`No client: ${opened.error}`);
    clients.set(kind, opened.value);
    opened.value.start();
    await until(opened.value.connection, ({ step }) => step === "ready");
  }
  let count = 0;
  const send: Send = async (from, age, content, preview) => {
    clock.setAge(age);
    count += 1;
    // The other one was moved before it could be sent.
    if (typeof content !== "string" && content.name !== words.lost) {
      deviceOf(from).files.add(content);
    }
    const client = clientOf(from);
    const isLink = typeof content === "string" && content.startsWith("https://");
    const sent = await (typeof content !== "string"
      ? client.sendFile(content, preview === undefined ? {} : { preview })
      : isLink
        ? client.sendLink(content)
        : client.sendText(content));
    if (!sent.ok) throw new Error(`Not sent: ${sent.error}`);
    return sent.value;
  };
  const all = [...clients.values()];
  const settle = async () => {
    const isSettled = (items: ReturnType<SharelyClient["items"]["get"]>) =>
      items.length === count && items.every(isDone);
    for (const client of all) await until(client.items, isSettled);
  };

  if (scene === "many") await sendMany(send, words);
  if (scene !== "many") {
    const photo = await createDemoPhoto(words.photo);
    // Just above what is downloaded without asking. Nobody does, until the relay deletes it.
    const old = createDemoFile(words.old, "application/pdf", 22 * MB);
    // One after the other, because the list follows the order in which the relay got them.
    const steps: Parameters<Send>[] = [
      ["windows", 3 * DAY - HOUR, words.wifi],
      ["macos", 2 * DAY, old],
      ["macos", DAY + HOUR, words.long],
      ["windows", 35 * MINUTE, "https://example.com/meeting/2026-12"],
      ["android", 6 * MINUTE, photo.file, photo.preview],
      ["macos", MINUTE, words.note],
    ];
    for (const step of steps) {
      if (step[2] === old && scene !== "states") continue;
      const id = await send(...step);
      if (step[2] === words.wifi) await clientOf("windows").setPinned(id, true);
      await settle();
    }
  }
  await settle();
  clock.setAge(0);
  if (scene === "states") {
    await send("macos", 0, createDemoFile(words.video, "video/mp4", 24 * MB));
    await settle();
    await send("windows", 0, createDemoFile(words.lost, "application/vnd.ms-excel", 88_000));
    pace.bytesPerMs = WATCHABLE;
    const draft = await send("windows", 0, createDemoFile(words.draft, "application/pdf", 20 * MB));
    // Stops after the first part.
    await until(clientOf("windows").items, (items) =>
      items.some(({ itemId, state }) => {
        return itemId === draft && state.step === "uploading" && state.transferred > 0;
      }),
    );
    await clientOf("windows").pause(draft);
  }
  for (const client of all) client.close();
}

const isDone = ({ state }: ReturnType<SharelyClient["items"]["get"]>[number]) =>
  state.step === "sent" ||
  state.step === "received" ||
  state.step === "offered" ||
  state.step === "failed";

/** A thousand in a bit less than a week, which is how long the relay keeps them. */
async function sendMany(send: Send, words: typeof ko) {
  const senders: DeviceKind[] = ["macos", "android", "windows"];
  for (let index = 999; index >= 0; index--) {
    const from = senders[index % senders.length] ?? "macos";
    const word = words.many[index % words.many.length];
    // Files only stay for a day.
    const isFile = index % 13 === 6 && index < 150;
    const content = isFile
      ? createDemoFile(`${word} ${index + 1}.pdf`, "application/pdf", 40_000 + index * 90)
      : index % 9 === 4
        ? `https://example.com/${index + 1}`
        : `${word} ${index + 1}`;
    await send(from, index * 9 * MINUTE, content);
  }
}
