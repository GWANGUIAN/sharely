import { type ExecFileSyncOptions, execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import type { CaptureLocale } from "./content.ts";
import type { RunningApp } from "./desktop.ts";
import { AppPage } from "./page.ts";

const ANDROID = fileURLToPath(new URL("../../../../apps/android/", import.meta.url));
/** Next to the installed app, which stays as it is. */
const PACKAGE = "stream.sharely.app.capture";
const DEBUG_PORT = 9334;
const START_MS = 30_000;

/** Only this build gets another name, and no push messages: Firebase does not know the name. */
const INIT_SCRIPT = `
allprojects { project ->
  project.afterEvaluate {
    if (project.path == ':app') project.android.defaultConfig.applicationId = '${PACKAGE}'
  }
  project.tasks.configureEach { task ->
    if (task.name.endsWith('GoogleServices')) task.enabled = false
  }
}
`;

const adb = (...args: string[]) => execFileSync("adb", args, { encoding: "utf8" });

function build(folder: string, relay: string) {
  const script = join(folder, "capture.gradle");
  writeFileSync(script, INIT_SCRIPT);
  const env = { ...process.env, VITE_RELAY: relay, VITE_RELAY_AUDIENCE: "relay.test" };
  const isWindows = process.platform === "win32";
  const options: ExecFileSyncOptions = {
    ...{ env, shell: isWindows },
    stdio: ["ignore", "ignore", "inherit"],
  };
  execFileSync("pnpm", ["run", "sync"], { ...options, cwd: ANDROID });
  const project = join(ANDROID, "android");
  const gradle = isWindows ? ".\\gradlew.bat" : "./gradlew";
  execFileSync(gradle, ["--init-script", `"${script}"`, ":app:assembleDebug", "--quiet"], {
    ...options,
    cwd: project,
  });
  return join(project, "app/build/outputs/apk/debug/app-debug.apk");
}

/** The real Android app on the phone that is connected by USB. Unlock it first. */
export async function startPhone(
  folder: string,
  relay: string,
  locale: CaptureLocale,
): Promise<RunningApp> {
  const { port } = new URL(relay);
  const apk = build(folder, relay);
  adb("install", "-r", apk);
  const remove = () => {
    adb("uninstall", PACKAGE);
    adb("reverse", "--remove", `tcp:${port}`);
  };
  try {
    adb("shell", "cmd", "locale", "set-app-locales", PACKAGE, "--locales", locale);
    adb("reverse", `tcp:${port}`, `tcp:${port}`);
    adb("shell", "am", "start", "-W", "-n", `${PACKAGE}/app.sharely.android.page.MainActivity`);
    const pid = adb("shell", "pidof", PACKAGE).trim();
    adb("forward", `tcp:${DEBUG_PORT}`, `localabstract:webview_devtools_remote_${pid}`);
    const page = await AppPage.open(DEBUG_PORT, START_MS);
    const stop = async () => {
      page.close();
      adb("forward", "--remove", `tcp:${DEBUG_PORT}`);
      await sleep(200);
      remove();
    };
    return { page, stop };
  } catch (error) {
    remove();
    throw error;
  }
}
