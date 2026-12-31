import assert from "node:assert/strict";
import { test } from "node:test";
import { workflowProblems } from "./workflow-rules.mjs";

const MAC = "${{ vars.MAC_RUNNER || 'macos-latest' }}";
const SHA = "a".repeat(40);

const problems = ({ file = "ci.yml", on = "push", top = {}, ...job }) =>
  workflowProblems(
    file,
    // JSON is YAML too.
    JSON.stringify({
      on,
      permissions: { contents: "read" },
      ...top,
      jobs: { a: { "runs-on": "ubuntu-latest", steps: [], ...job } },
    }),
  );
const secretStep = [{ run: "x", env: { TOKEN: "${{ secrets.TOKEN }}" } }];

test("allows the usual workflows", () => {
  assert.deepEqual(problems({ on: { pull_request: null, push: { branches: ["main"] } } }), []);
  assert.deepEqual(problems({ steps: [{ uses: `actions/checkout@${SHA}` }] }), []);
  assert.deepEqual(problems({ steps: secretStep, environment: "production" }), []);
  assert.deepEqual(
    problems({
      "runs-on": "${{ matrix.os }}",
      strategy: { matrix: { os: ["windows-latest", "macos-latest"] } },
    }),
    [],
  );
});

test("lets only the release use the MacBook", () => {
  assert.deepEqual(problems({ file: "release.yml", "runs-on": MAC }), []);
  assert.equal(problems({ file: "ci.yml", "runs-on": MAC }).length, 1);
  assert.equal(problems({ file: "release.yml", "runs-on": MAC, on: "pull_request" }).length, 1);
});

test("finds the MacBook however it is written", () => {
  for (const runner of [
    "self-hosted",
    "sharely-mac",
    ["self-hosted", "macOS"],
    { group: "Default" },
    "${{ vars.MAC_RUNNER }}",
    "${{ matrix.os }}",
  ])
    assert.notEqual(problems({ on: "pull_request", "runs-on": runner }).length, 0);
  for (const matrix of [
    { os: ["ubuntu-latest", "sharely-mac"] },
    { os: ["ubuntu-latest"], include: [{ os: "sharely-mac" }] },
    { os: "${{ fromJSON(vars.OS) }}" },
  ])
    assert.notEqual(problems({ "runs-on": "${{ matrix.os }}", strategy: { matrix } }).length, 0);
  assert.notEqual(problems({ top: { env: { WHERE: "${{ vars.MAC_RUNNER }}" } } }).length, 0);
});

test("keeps secrets away from pull requests and out of jobs without the environment", () => {
  assert.equal(problems({ steps: secretStep }).length, 1);
  const pull = { on: "pull_request", environment: "production" };
  assert.equal(problems({ ...pull, steps: secretStep }).length, 1);
  assert.equal(problems(pull).length, 1);
  for (const env of ["${{ toJSON(secrets) }}", "${{ secrets['TOKEN'] }}"])
    assert.equal(problems({ env: { X: env } }).length, 1);
  assert.equal(problems({ top: { env: { X: "${{ secrets.TOKEN }}" } } }).length, 1);
  assert.notEqual(problems({ uses: `./x.yml@${SHA}`, secrets: "inherit" }).length, 0);
});

test("refuses triggers that run code of others with our rights", () => {
  for (const trigger of ["pull_request_target", "workflow_run", "issue_comment"])
    assert.notEqual(problems({ on: [trigger] }).length, 0);
});

test("refuses wide permissions and actions that can change", () => {
  assert.equal(problems({ top: { permissions: "write-all" } }).length, 1);
  assert.equal(problems({ top: { permissions: undefined } }).length, 1);
  assert.equal(problems({ steps: [{ uses: "actions/checkout@v7" }] }).length, 1);
});
