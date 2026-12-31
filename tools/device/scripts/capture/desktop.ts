import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import type { CaptureLocale } from "./content.ts";
import { AppPage } from "./page.ts";
import { endTree } from "./relay.ts";

const DESKTOP = fileURLToPath(new URL("../../../../apps/desktop/", import.meta.url));
/** Neither the installed app nor the one for development: both can hold real content. */
const IDENTIFIER = "app.sharely.desktop.capture";
const DEBUG_PORT = 9333;
/** The first build of the Rust part takes minutes. */
const START_MS = 15 * 60_000;
/** The size of the window when it is opened for the first time, see `windows.rs`. */
const SCREEN = { width: 760, height: 720, deviceScaleFactor: 2, mobile: false };

export interface RunningApp {
  page: AppPage;
  stop(): Promise<void>;
}

function dataFolder(): string {
  const { LOCALAPPDATA } = process.env;
  if (!LOCALAPPDATA) throw new Error("this works on Windows only");
  return join(LOCALAPPDATA, IDENTIFIER);
}

const forgetData = () =>
  rm(dataFolder(), { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });

/** The real Windows app, new and connected to nothing. */
export async function startDesktop(
  folder: string,
  relay: string,
  locale: CaptureLocale,
): Promise<RunningApp> {
  await forgetData();
  const config = join(folder, "tauri.capture.json");
  writeFileSync(config, JSON.stringify({ identifier: IDENTIFIER }));
  const cli = createRequire(join(DESKTOP, "package.json")).resolve("@tauri-apps/cli/package.json");
  const args = ["dev", "--no-watch", "--config", "src-tauri/tauri.dev.conf.json", "--config"];
  const child = spawn(process.execPath, [join(dirname(cli), "tauri.js"), ...args, config], {
    cwd: DESKTOP,
    stdio: ["ignore", "ignore", "inherit"],
    env: {
      ...process.env,
      VITE_RELAY: relay,
      VITE_RELAY_AUDIENCE: "relay.test",
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${DEBUG_PORT} --lang=${locale}`,
    },
  });
  const end = async () => {
    endTree(child);
    await sleep(500);
    await forgetData();
  };
  try {
    const page = await AppPage.open(DEBUG_PORT, START_MS, () => child.exitCode === null);
    await page.send("Emulation.setDeviceMetricsOverride", SCREEN);
    const stop = async () => {
      page.close();
      await end();
    };
    return { page, stop };
  } catch (error) {
    await end();
    throw error;
  }
}
