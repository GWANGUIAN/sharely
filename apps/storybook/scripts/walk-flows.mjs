/**
 * Walks through the prototype flows in a running Storybook and saves a picture of each step.
 * Usage: node scripts/walk-flows.mjs <output folder> [http://localhost:6006] [flow names]
 */
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";

const [folder, origin = "http://localhost:6006", ...only] = process.argv.slice(2);
if (!folder) throw new Error("Give an output folder");
await mkdir(folder, { recursive: true });

const KEY = "SHRL-7K4M-Q2XP-9RTD-H6WB";
const WIDTHS = [375, 768, 1280];
const browser = await chromium.launch();

async function open(story, { width = 1280, locale = "ko", args = "" } = {}) {
  const page = await browser.newPage({ viewport: { width, height: 800 } });
  page.setDefaultTimeout(10_000);
  page.on("pageerror", (error) => {
    throw error;
  });
  await page.goto(
    `${origin}/iframe.html?id=${story}&viewMode=story&args=${args}&globals=theme:dark;locale:${locale}`,
  );
  return page;
}
const shot = (page, name) => page.screenshot({ path: join(folder, `${name}.png`) });

async function noSidewaysScroll(page, name) {
  const extra = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  if (extra > 0) throw new Error(`${name} is ${extra}px too wide`);
}

/** Reaches a control the way a keyboard user does. Counts only presses, never sets the focus. */
async function tabTo(page, target, limit = 60) {
  for (let presses = 0; presses <= limit; presses++) {
    const focused = await target.evaluate(
      (element) => document.hasFocus() && element === document.activeElement,
    );
    if (focused) return presses;
    await page.keyboard.press("Tab");
  }
  throw new Error(`Tab never reached ${target}`);
}

const flows = {
  async qr() {
    const page = await open("flows-1-connect--pc-and-phone");
    const pc = page.frameLocator('iframe[title="DESKTOP-7Q2"]');
    const phone = page.frameLocator('iframe[title="Galaxy S20+"]');
    await pc.getByLabel("연결 코드 또는 등록키").fill(KEY);
    await shot(page, "qr-1-start");
    await pc.getByRole("button", { name: "계속" }).click();
    await pc.getByRole("img", { name: "다른 기기를 연결하는 QR 코드" }).waitFor();
    await phone.getByRole("button", { name: "QR 찍기" }).click();
    await shot(page, "qr-2-scan");
    await phone.getByRole("button", { name: /시연: QR/ }).click();
    await phone.getByText("연결됐어요").waitFor();
    await pc.getByRole("button", { name: "연결 취소" }).waitFor();
    await shot(page, "qr-3-connected");
    await phone.getByRole("button", { name: "인사 보내기" }).click();
    await pc.getByText("안녕! Galaxy S20+에서 보냈어요").waitFor();
    await shot(page, "qr-4-greeting");
  },
  async undo() {
    const page = await open("flows-1-connect--pc-and-phone");
    const pc = page.frameLocator('iframe[title="DESKTOP-7Q2"]');
    const phone = page.frameLocator('iframe[title="Galaxy S20+"]');
    await pc.getByLabel("연결 코드 또는 등록키").fill(KEY);
    await pc.getByRole("button", { name: "계속" }).click();
    await phone.getByRole("button", { name: "QR 찍기" }).click();
    await phone.getByRole("button", { name: /시연: QR/ }).click();
    await pc.getByRole("button", { name: "연결 취소" }).click();
    await phone.getByText(/다른 기기에서 연결을 취소했어요/).waitFor();
    await shot(page, "undo");
  },
  /** Both PCs with the keyboard only. */
  async code() {
    const page = await open("flows-1-connect--pc-and-pc");
    const first = page.frameLocator('iframe[title="DESKTOP-7Q2"]');
    const second = page.frameLocator('iframe[title="MacBook Air"]');
    await tabTo(page, first.getByLabel("연결 코드 또는 등록키"));
    await page.keyboard.type(KEY);
    await page.keyboard.press("Enter");
    await first.getByText("482 913").waitFor();
    await tabTo(page, second.getByLabel("연결 코드 또는 등록키"));
    await page.keyboard.type("482913");
    await page.keyboard.press("Enter");
    await second.getByText("다른 기기에서 이 그림을 고르세요").waitFor();
    await shot(page, "code-1-pictures");
    const match = first.getByRole("button", { name: /고래.*선인장.*자전거/ });
    await match.waitFor();
    await tabTo(page, match);
    await page.keyboard.press("Enter");
    await second.getByText("연결됐어요").waitFor();
    await shot(page, "code-2-connected");
    await tabTo(page, second.getByRole("button", { name: "나중에 하기" }));
    await page.keyboard.press("Control+Shift+KeyC");
    await second.getByRole("button", { name: "복사: 단축키로 보낸 첫 문장이에요" }).waitFor();
  },
  async timeline() {
    const page = await open("flows-2-timeline--few");
    const pc = page.frameLocator('iframe[title="DESKTOP-7Q2"]');
    const phone = page.frameLocator('iframe[title="Galaxy S20+"]');
    await phone.getByRole("button", { name: "클립보드 보내기" }).click();
    await pc.getByText("서울시 마포구 월드컵북로 12, 3층").waitFor();
    await shot(page, "timeline-1-few");
    await page.getByText("인터넷 끊기").click();
    await pc.getByLabel("보낼 내용").fill("오프라인에서 보낸 글");
    await page.keyboard.press("Enter");
    await pc.getByText("연결되면 보내요").waitFor();
    await shot(page, "timeline-2-offline");
    await pc.getByRole("button", { name: "다시 확인" }).click();
    await phone.getByText("오프라인에서 보낸 글").waitFor();
    await page.getByText("폰 화면 잠그기").click();
    await pc.getByLabel("보낼 내용").fill("알림으로 온 글");
    await page.keyboard.press("Enter");
    await phone.getByText("눌러서 복사").waitFor();
    await shot(page, "timeline-3-notification");
    await phone.getByText("눌러서 복사").click();
    await phone.getByRole("button", { name: "복사됨: 알림으로 온 글" }).waitFor();
    await shot(page, "timeline-4-opened");
  },
  async files() {
    const page = await open("flows-2-timeline--every-state");
    const pc = page.frameLocator('iframe[title="DESKTOP-7Q2"]');
    await pc.getByRole("button", { name: "이어서 하기" }).click();
    await pc.getByText("36%").waitFor({ state: "detached" });
    await pc.getByRole("button", { name: "받기" }).click();
    await pc.getByText(/받는 중/).waitFor();
    await shot(page, "files-moving");
  },
  async shortcuts() {
    const page = await open("flows-3-shortcuts--desktop-and-settings");
    const pc = page.frameLocator('iframe[title="DESKTOP-7Q2"]');
    const press = (name) => page.getByRole("button", { name, exact: true }).click();
    await page.getByText("Chrome", { exact: true }).click();
    await press("복사 단축키 누르기");
    await page.getByText("Chrome에도 같은 단축키가 있어요").waitFor();
    await shot(page, "shortcuts-1-overlap");
    await page.getByText("1Password", { exact: true }).click();
    await press("복사 단축키 누르기");
    await page.getByText("비밀번호로 표시된 내용이라").waitFor();
    await shot(page, "shortcuts-2-password");
    await page.getByText("Notepad", { exact: true }).click();
    await press("지난 항목 단축키 누르기");
    await page.getByRole("option").first().waitFor();
    await shot(page, "shortcuts-3-panel");
    await page.keyboard.press("Enter");
    await pc.getByRole("button", { name: "설정" }).click();
    await pc.getByText("Ctrl+Alt", { exact: true }).click();
    await pc.getByText(/다른 앱이 Ctrl\+Alt\+C/).waitFor();
    await shot(page, "shortcuts-4-taken");
  },
  /** One PC, from sending to disconnecting a device, with the keyboard only. */
  async keyboard() {
    const page = await open("flows-device--device", { args: "kind:windows;scene:few" });
    const button = (name) => page.getByRole("button", { name });
    const box = page.getByLabel("보낼 내용");
    await box.waitFor();
    await tabTo(page, box);
    await page.keyboard.type("키보드로 보낸 글");
    await page.keyboard.press("Enter");
    const row = button("복사: 키보드로 보낸 글").first();
    await row.waitFor();
    await page.keyboard.press("Home");
    await tabTo(page, row);
    await page.keyboard.press("Enter");
    await button("복사됨: 키보드로 보낸 글").first().waitFor();
    await tabTo(page, button("설정"));
    await page.keyboard.press("Enter");
    const pair = page.getByRole("radio", { name: "Ctrl+Shift" });
    await pair.waitFor();
    await tabTo(page, pair);
    await page.keyboard.press("ArrowDown");
    await page.getByText("바꿨어요.").waitFor();
    const recorder = button(/^지난 항목 고르기/);
    await tabTo(page, recorder);
    await page.keyboard.press("Enter");
    await page.keyboard.press("Control+Shift+Digit9");
    await button(/^지난 항목 고르기.*9/).waitFor();
    await shot(page, "keyboard-1-shortcut");
    await page.keyboard.press("Escape");
    await pair.waitFor({ state: "detached" });
    await tabTo(page, button("내 기기 3대 보기"));
    await page.keyboard.press("Enter");
    const remove = button("MacBook Air 연결 끊기");
    await remove.waitFor();
    await tabTo(page, remove);
    await page.keyboard.press("Enter");
    await tabTo(page, page.getByRole("button", { name: "연결 끊기", exact: true }));
    await shot(page, "keyboard-2-remove");
    await page.keyboard.press("Enter");
    await page.getByText("MacBook Air의 연결을 끊었어요").first().waitFor();
  },
  /** The panels behind the header, at every width and in both languages. */
  async panels() {
    const names = {
      ko: { settings: "설정", devices: "내 기기 3대 보기", recovery: "복구 코드 만들기" },
      en: { settings: "Settings", devices: "See my 3 devices", recovery: "Create a recovery code" },
    };
    await Promise.all(
      WIDTHS.flatMap((width) =>
        ["ko", "en"].map(async (locale) => {
          const kind = width < 640 ? "galaxy" : "windows";
          for (const panel of ["settings", "devices"]) {
            const page = await open("flows-device--device", {
              width,
              locale,
              args: `kind:${kind};scene:few`,
            });
            await page.getByRole("button", { name: names[locale][panel] }).click();
            const dialog = page.getByRole("dialog");
            await dialog.waitFor();
            await dialog.evaluate((element) =>
              Promise.all(element.getAnimations({ subtree: true }).map(({ finished }) => finished)),
            );
            const name = `${panel}-${width}-${locale}`;
            await noSidewaysScroll(page, name);
            await shot(page, name);
            if (panel === "settings") {
              await page.getByRole("button", { name: names[locale].recovery }).click();
              await shot(page, `recovery-${width}-${locale}`);
            }
            await page.close();
          }
        }),
      ),
    );
  },
  /** Time to the first screen, and the longest frame while 1,000 items scroll by. */
  async thousand() {
    const page = await open("flows-device--device", { args: "kind:windows;scene:many" });
    await page.getByText("오늘", { exact: true }).waitFor();
    const { rows, longest } = await page.evaluate(async () => {
      let longest = 0;
      let before = performance.now();
      const count = () => document.querySelectorAll("li").length;
      for (let frame = 0; frame < 2000 && count() < 1000; frame++) {
        window.scrollBy(0, 400);
        await new Promise(requestAnimationFrame);
        const now = performance.now();
        longest = Math.max(longest, now - before);
        before = now;
      }
      return { rows: count(), longest: Math.round(longest) };
    });
    console.log(`     1,000 items: ${rows} rows drawn at the end, longest frame ${longest}ms`);
  },
  async widths() {
    const screens = [
      ["first-pc", "flows-device--device", "kind:windows"],
      ["phone", "flows-device--device", "kind:galaxy"],
      ["add-device", "flows-device--device", "kind:windows;firstDevice:windows"],
      ["few-pc", "flows-device--device", "kind:windows;scene:few"],
      ["few-phone", "flows-device--device", "kind:galaxy;scene:few"],
      ["states", "flows-device--device", "kind:windows;scene:states"],
      ["empty", "flows-device--device", "kind:galaxy;scene:empty"],
      ["android-web", "flows-web-visit--android", ""],
      ["iphone-web", "flows-web-visit--iphone", ""],
    ];
    await Promise.all(
      WIDTHS.flatMap((width) =>
        ["ko", "en"].map(async (locale) => {
          for (const [name, story, args] of screens) {
            const page = await open(story, { width, locale, args });
            await page.locator("#storybook-root h1").first().waitFor();
            await noSidewaysScroll(page, `${name} ${width} ${locale}`);
            await shot(page, `${name}-${width}-${locale}`);
            await page.close();
          }
        }),
      ),
    );
  },
};

const chosen = Object.keys(flows).filter((name) => only.length === 0 || only.includes(name));
try {
  const results = await Promise.allSettled(chosen.map((name) => flows[name]()));
  for (const [index, name] of chosen.entries()) {
    const result = results[index];
    console.log(result.status === "fulfilled" ? `ok   ${name}` : `FAIL ${name}: ${result.reason}`);
    if (result.status === "rejected") process.exitCode = 1;
  }
} finally {
  await browser.close();
}
