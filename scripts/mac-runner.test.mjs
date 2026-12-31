import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const script = readFileSync(new URL("./mac-runner.sh", import.meta.url), "utf8");

/** The check of the runner as bash writes it, with a harmless command in place of the real one. */
const hook = () => {
  const start = script.indexOf("cat > check-job.sh");
  const part = script.slice(start, script.indexOf("\nHOOK\n", start) + 6);
  const written = execFileSync("bash", ["-c", part.replace("> check-job.sh ", "")], {
    encoding: "utf8",
    env: { PATH: process.env.PATH, repo: "GWANGUIAN/sharely" },
  });
  const safe = written.replaceAll("/usr/bin/pkill", "echo KILL");
  assert.ok(safe.includes("echo KILL -KILL -u") && !safe.includes("pkill"));
  return safe;
};

const run = (ref, event = "push") =>
  spawnSync("bash", ["-c", hook()], {
    encoding: "utf8",
    env: { PATH: process.env.PATH, GITHUB_WORKFLOW_REF: ref, GITHUB_EVENT_NAME: event },
  });

const release = "GWANGUIAN/sharely/.github/workflows/release.yml";
const skip = process.platform === "win32" && "needs bash";

test("the runner takes the release of main and of a version", { skip }, () => {
  assert.equal(run(`${release}@refs/tags/v1.2.3`).status, 0);
  assert.equal(run(`${release}@refs/heads/main`, "workflow_dispatch").status, 0);
});

test("the runner ends everything for any other job", { skip }, () => {
  for (const [ref, event] of [
    [undefined],
    [`${release}@refs/pull/1/merge`, "pull_request"],
    [`${release}@refs/heads/main`, "pull_request_target"],
    [`${release}@refs/heads/other`, "workflow_dispatch"],
    [`${release}@refs/heads/main2`],
    [`${release}@refs/tags/v1.2.3-x`],
    ["GWANGUIAN/sharely/.github/workflows/ci.yml@refs/heads/main"],
    ["other/sharely/.github/workflows/release.yml@refs/heads/main"],
    [`x/${release}@refs/heads/main`],
  ]) {
    const result = run(ref, event);
    assert.equal(result.status, 1, String(ref));
    assert.match(result.stdout, /KILL -KILL -u \d+/);
  }
});
