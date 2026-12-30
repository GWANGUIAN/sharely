/**
 * Walks through the prototype flows in a running Storybook and saves a picture of each step.
 * Usage: node scripts/walk-flows.mjs <output folder> [http://localhost:6006]
 */
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";

const [folder, origin = "http://localhost:6006"] = process.argv.slice(2);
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
    await first.getByLabel("연결 코드 또는 등록키").focus();
    await page.keyboard.type(KEY);
    await page.keyboard.press("Enter");
    await first.getByText("482 913").waitFor();
    await second.getByLabel("연결 코드 또는 등록키").focus();
    await page.keyboard.type("482913");
    await page.keyboard.press("Enter");
    await second.getByText("다른 기기에서 이 그림을 고르세요").waitFor();
    await shot(page, "code-1-pictures");
    const match = first.getByRole("button", { name: /고래.*선인장.*자전거/ });
    await first.locator("body").press("Tab");
    for (let presses = 0; presses < 10; presses++) {
      if (await match.evaluate((element) => element === document.activeElement)) break;
      await page.keyboard.press("Tab");
    }
    await page.keyboard.press("Enter");
    await second.getByText("연결됐어요").waitFor();
    await shot(page, "code-2-connected");
  },
  async widths() {
    const screens = [
      ["first-pc", "flows-device--device", "kind:windows"],
      ["phone", "flows-device--device", "kind:galaxy"],
      ["add-device", "flows-device--device", "kind:windows;firstDevice:windows"],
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

try {
  const results = await Promise.allSettled(Object.values(flows).map((walk) => walk()));
  for (const [index, name] of Object.keys(flows).entries()) {
    const result = results[index];
    console.log(result.status === "fulfilled" ? `ok   ${name}` : `FAIL ${name}: ${result.reason}`);
    if (result.status === "rejected") process.exitCode = 1;
  }
} finally {
  await browser.close();
}
