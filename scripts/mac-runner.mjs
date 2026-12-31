// Turns this Mac into a runner of GitHub Actions for one job: the macOS part of a release.
// Usage: pnpm mac-runner. When and why: docs/architecture/release.md, docs/decisions/0008-mac-runner.md
// Only this account is signed in to GitHub. The job runs in another account without any rights.
import { execFileSync, spawn } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { join } from "node:path";

const repo = "GWANGUIAN/sharely";
const account = "ci-runner";
const label = "sharely-mac";
const variable = "MAC_RUNNER";

const read = (command, args) =>
  execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const api = (path, args = []) => read("gh", ["api", `repos/${repo}/actions/${path}`, ...args]);

function stop(message) {
  console.error(message);
  process.exit(1);
}

/** The home of the other account, once it is sure that it can read nothing here and is no admin. */
function checkAccount() {
  let groups;
  try {
    groups = read("id", ["-Gn", account]).split(" ");
  } catch {
    stop(`${account} 계정이 없습니다. docs/manual-tasks.md의 M-20을 따라 만드세요.`);
  }
  if (groups.includes("admin")) stop(`${account}은 관리자가 아닌 표준 계정이어야 합니다.`);
  if ((statSync(homedir()).mode & 0o077) !== 0) {
    stop(
      "다른 계정이 이 계정의 홈 폴더를 읽을 수 있습니다. 아래 명령으로 막은 뒤 다시 실행하세요.\nchmod 700 ~",
    );
  }
  const home = read("dscl", [".", "-read", `/Users/${account}`, "NFSHomeDirectory"]);
  return home.replace(/^NFSHomeDirectory:\s*/, "");
}

/** The registration is a secret, so it goes through standard input and not the command line. */
function runOneJob(home, download, jitConfig) {
  const child = spawn(
    "caffeinate",
    [
      "-i",
      ...["sudo", "-u", account, "/usr/bin/env", "-i"],
      ...[`HOME=${home}`, `USER=${account}`, `LOGNAME=${account}`, "SHELL=/bin/bash"],
      ...["LANG=en_US.UTF-8", "PATH=/usr/bin:/bin:/usr/sbin:/sbin"],
      ...["/bin/bash", "-c", readFileSync(join(import.meta.dirname, "mac-runner.sh"), "utf8")],
      ...["mac-runner", download.download_url, download.sha256_checksum, repo],
    ],
    { cwd: "/", stdio: ["pipe", "inherit", "inherit"] },
  );
  child.stdin.end(`${jitConfig}\n`);
  return new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", resolve);
  });
}

const home = checkAccount();
console.log(`${account} 계정으로 실행하려면 이 맥의 관리자 암호가 필요합니다.`);
execFileSync("sudo", ["-v"], { stdio: "inherit" });

const download = JSON.parse(api("runners/downloads")).find(
  (one) => one.os === "osx" && one.architecture === "arm64",
);
if (!download?.sha256_checksum) stop("GitHub에서 러너의 주소와 해시를 받지 못했습니다.");

// The runner gets Ctrl+C too and ends. This process still has to clean up after it.
const waitForRunner = () => console.log("러너가 끝나면 정리합니다. 잠시 기다려 주세요.");
process.on("SIGINT", waitForRunner);
process.on("SIGTERM", waitForRunner);

const { runner, encoded_jit_config: jitConfig } = JSON.parse(
  api("runners/generate-jitconfig", [
    ...["-f", `name=${hostname().split(".")[0]}-${Date.now()}`, "-F", "runner_group_id=1"],
    ...["-f", `labels[]=${label}`],
  ]),
);
let code = 1;
try {
  read("gh", ["variable", "set", variable, "--repo", repo, "--body", label]);
  console.log(
    "러너를 켭니다. macOS 작업 하나를 마치면 스스로 끝납니다. 그만두려면 Ctrl+C를 누르세요.",
  );
  code = await runOneJob(home, download, jitConfig);
} finally {
  // GitHub has removed a runner that did its job. Only an unused one is left.
  const clean = (what, args) => {
    try {
      read("gh", args);
    } catch (error) {
      if (/HTTP 404|not found/i.test(String(error.stderr))) return;
      code = 1;
      console.error(`${what} 지우지 못했습니다. 저장소 설정에서 직접 지우세요.\n${error.stderr}`);
    }
  };
  clean(`변수 ${variable}를`, ["variable", "delete", variable, "--repo", repo]);
  clean("러너 등록을", ["api", "-X", "DELETE", `repos/${repo}/actions/runners/${runner.id}`]);
}
console.log("러너를 껐습니다. 다음 macOS 작업은 GitHub의 맥에서 실행됩니다.");
process.exit(code ?? 1);
