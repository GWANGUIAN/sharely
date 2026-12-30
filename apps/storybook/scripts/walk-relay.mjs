/**
 * Connects two separate browsers through a real relay on this computer, and shares both ways.
 * Usage: RELAY_KEY=<registration key> node scripts/walk-relay.mjs <output folder> [storybook] [port]
 */
import { join } from "node:path";
import { chromium } from "playwright";

const [folder, origin = "http://localhost:6006", port = "8787"] = process.argv.slice(2);
const key = process.env.RELAY_KEY;
if (!folder || !key) throw new Error("Give an output folder and RELAY_KEY");

// Two browsers, not two tabs: nothing can be shared except through the relay.
const browsers = await Promise.all([chromium.launch(), chromium.launch()]);
async function open(browser, kind) {
  const page = await browser.newPage({ viewport: { width: 768, height: 800 } });
  page.setDefaultTimeout(15_000);
  const args = `kind:${kind};relayPort:${port}`;
  await page.goto(`${origin}/iframe.html?id=flows-device--device&viewMode=story&args=${args}`);
  return page;
}

try {
  const [pc, mac] = await Promise.all([open(browsers[0], "windows"), open(browsers[1], "macos")]);
  const shot = (page, name) => page.screenshot({ path: join(folder, `relay-${name}.png`) });
  const entry = (page) => page.getByLabel("연결 코드 또는 등록키");
  await entry(pc).fill(key);
  await pc.keyboard.press("Enter");
  const code = await pc.getByText(/^\d{3} \d{3}$/).textContent();
  await entry(mac).fill(code);
  await mac.keyboard.press("Enter");
  await mac.getByText("다른 기기에서 이 그림을 고르세요").waitFor();
  const names = await mac.getByRole("main").locator("span.text-label").allTextContents();
  await pc.getByRole("button", { name: new RegExp(names.join(".*")) }).click();
  await mac.getByRole("button", { name: "네", exact: true }).click();
  await mac.getByText("연결됐어요").first().waitFor();
  console.log("ok   connected with a code and pictures");

  const send = async (page, text) => {
    await page.getByLabel("보낼 내용").fill(text);
    await page.keyboard.press("Enter");
  };
  await send(pc, "PC에서 맥으로");
  await mac.getByText("PC에서 맥으로").waitFor();
  await send(mac, "맥에서 PC로");
  await pc.getByText("맥에서 PC로").waitFor();
  await pc.getByText("도착했어요").first().waitFor();
  console.log("ok   text both ways, and the sender knows that it arrived");

  await pc.getByRole("button", { name: "파일이나 사진 고르기" }).click();
  await mac.getByText("sharely-demo.pdf").waitFor();
  await mac.getByRole("button", { name: "열기: sharely-demo.pdf" }).waitFor({ timeout: 40_000 });
  console.log("ok   a file of 12 MB");
  await shot(pc, "pc");
  await shot(mac, "mac");

  await mac.getByRole("button", { name: "내 기기 2대 보기" }).click();
  await mac.getByRole("button", { name: "DESKTOP-7Q2 연결 끊기" }).click();
  await mac.getByRole("button", { name: "연결 끊기", exact: true }).click();
  await pc.getByRole("button", { name: "다시 연결하기" }).waitFor();
  console.log("ok   a removed device is told so");
  await shot(pc, "removed");
} finally {
  await Promise.all(browsers.map((browser) => browser.close()));
}
