// Builds the signed file that people download. Asks for the password of the key, unless
// ANDROID_KEYSTORE_PASSWORD is set, as in a workflow. The password goes nowhere but to the build.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative } from "node:path";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";

const app = join(import.meta.dirname, "..");
const project = join(app, "android");
const isWindows = process.platform === "win32";
const { env } = process;

const javaHome = env.JAVA_HOME ?? stop("Set JAVA_HOME, for example to the jbr of Android Studio.");
const sdk =
  env.ANDROID_HOME ??
  (isWindows ? join(env.LOCALAPPDATA ?? "", "Android", "Sdk") : stop("Set ANDROID_HOME."));
const keystore = env.ANDROID_KEYSTORE_PATH ?? join(homedir(), ".sharely", "sharely-release.jks");
if (!existsSync(keystore)) stop(`No key at ${keystore}. See M-10.`);
if (!existsSync(join(project, "app", "google-services.json")))
  stop("Without android/app/google-services.json nothing could wake the app.");

const password = env.ANDROID_KEYSTORE_PASSWORD ?? (await askPassword());
const problem = keyProblem(password);
if (problem) stop(`The key does not open: ${problem}`);
const signing = {
  ...env,
  JAVA_HOME: javaHome,
  ANDROID_HOME: sdk,
  ANDROID_KEYSTORE_PATH: keystore,
  ANDROID_KEYSTORE_PASSWORD: password,
  ANDROID_KEY_ALIAS: env.ANDROID_KEY_ALIAS ?? "sharely",
  // `keytool` gives the key the password of its file unless told otherwise.
  ANDROID_KEY_PASSWORD: env.ANDROID_KEY_PASSWORD ?? password,
};

run("pnpm", ["run", "sync"], app, env);
// A daemon or the configuration cache would keep the password.
const once = ["--no-daemon", "--no-configuration-cache", "--console=plain"];
const gradle = isWindows ? ".\\gradlew.bat" : "./gradlew";
run(gradle, [":app:assembleRelease", ...once], project, signing);

const file = join(project, "app/build/outputs/apk/release/app-release.apk");
const tools = join(sdk, "build-tools");
const newest = readdirSync(tools)
  .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
  .at(-1);
const signer = join(tools, newest ?? stop(`No build tools in ${tools}.`), "lib", "apksigner.jar");
const java = join(javaHome, "bin", "java");
const report = execFileSync(java, ["-jar", signer, "verify", "--print-certs", file], {
  encoding: "utf8",
});
console.log(`\n${relative(process.cwd(), file)}`);
console.log(`SHA-256 of the key: ${/SHA-256 digest: (\w+)/.exec(report)?.[1]}`);

function run(program: string, parameters: string[], cwd: string, variables: NodeJS.ProcessEnv) {
  try {
    execFileSync(program, parameters, { cwd, stdio: "inherit", shell: isWindows, env: variables });
  } catch {
    stop(`${program} failed.`); // It has said why.
  }
}

/** Asks again after a mistake, before the long build. */
async function askPassword(): Promise<string> {
  for (let attempt = 1; attempt < 3; attempt++) {
    const answer = await askHidden("Password of the key: ");
    if (!keyProblem(answer)) return answer;
    console.error("That password does not open the key.");
  }
  return askHidden("Password of the key: ");
}

/** What `keytool` says, which tells a wrong password from a damaged file. It repeats neither. */
function keyProblem(candidate: string): string | null {
  const keytool = join(javaHome, "bin", "keytool");
  const parameters = ["-J-Duser.language=en", "-list", "-keystore", keystore];
  const { status, stdout } = spawnSync(keytool, [...parameters, "-storepass:env", "CANDIDATE"], {
    env: { ...env, CANDIDATE: candidate },
    encoding: "utf8",
  });
  return status === 0 ? null : (stdout?.split("\n")[0] ?? "keytool does not start");
}

async function askHidden(question: string): Promise<string> {
  if (!process.stdin.isTTY) stop("Set ANDROID_KEYSTORE_PASSWORD, or run this in a terminal.");
  const silent = new Writable({ write: (_text, _encoding, done) => done() });
  const input = createInterface({ input: process.stdin, output: silent, terminal: true });
  input.on("SIGINT", () => stop("Stopped."));
  process.stdout.write(question);
  const answer = await input.question("");
  input.close();
  process.stdout.write("\n");
  return answer;
}

function stop(reason: string): never {
  console.error(reason);
  process.exit(1);
}
