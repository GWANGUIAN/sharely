// What a workflow of this public repository must not do. Anybody can send a pull request, so nothing
// that starts from one may reach a secret or the MacBook: docs/decisions/0008-mac-runner.md.
import { parse } from "yaml";

const TRIGGERS = ["push", "pull_request", "workflow_dispatch"];
/** Free for public repositories, and thrown away after the job. */
const RUNNERS = ["ubuntu-latest", "windows-latest", "macos-latest"];
const MAC_RUNNER = "${{ vars.MAC_RUNNER || 'macos-latest' }}";
const RELEASE = "release.yml";

const namesOf = (value) =>
  typeof value === "string" ? [value] : Array.isArray(value) ? value : Object.keys(value ?? {});

/** Every text in a part of the workflow. Comments are gone already. */
function textsOf(value) {
  if (typeof value === "string") return [value];
  if (value === null || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, inner]) => [key, ...textsOf(inner)]);
}

/** `secrets.NAME`, `secrets['NAME']`, `toJSON(secrets)` and `secrets: inherit`. */
const usesSecrets = (value) =>
  textsOf(value).some((text) => text === "secrets" || /\$\{\{[^}]*\bsecrets\b/i.test(text));
const mentionsMac = (value) =>
  textsOf(value).some((text) => /self-hosted|MAC_RUNNER|sharely-mac\b/i.test(text));

function runnersOf(job) {
  const runner = job["runs-on"];
  const matrix = /^\$\{\{\s*matrix\.([\w-]+)\s*\}\}$/.exec(String(runner))?.[1];
  // Rows of `include` could bring other values, so such a matrix is not taken apart.
  if (matrix && !job.strategy?.matrix?.include) return job.strategy?.matrix?.[matrix] ?? [runner];
  return [runner];
}

function jobProblems(file, name, job, fromPullRequest) {
  const problems = [];
  const say = (text) => problems.push(`${file}, ${name}: ${text}`);
  const { "runs-on": runner, ...rest } = job;
  if (runner === MAC_RUNNER) {
    if (file !== RELEASE || fromPullRequest) say("only the release may run on the MacBook");
  } else {
    for (const one of [runnersOf(job)].flat()) {
      if (!RUNNERS.includes(one)) say(`${JSON.stringify(one)} is not a free runner of GitHub`);
    }
  }
  if (mentionsMac(rest)) say("the MacBook is chosen in runs-on and nowhere else");
  if (usesSecrets(job)) {
    if (fromPullRequest) say("a pull request must not reach a secret");
    const environment = job.environment?.name ?? job.environment;
    if (environment !== "production") say("a secret needs environment: production");
  } else if (job.environment && fromPullRequest) {
    say("a pull request must not use an environment");
  }
  const actions = [job, ...(job.steps ?? [])].map((step) => step.uses).filter(Boolean);
  for (const action of actions) {
    if (!/@[0-9a-f]{40}$/.test(action)) say(`${action} is not pinned to a commit`);
  }
  return problems;
}

/** @returns {string[]} */
export function workflowProblems(file, source) {
  const { jobs = {}, ...top } = parse(source);
  const triggers = namesOf(top.on);
  const problems = triggers
    .filter((trigger) => !TRIGGERS.includes(trigger))
    .map((trigger) => `${file}: ${trigger} is not an allowed trigger`);
  const fromPullRequest = triggers.some((trigger) => trigger.startsWith("pull_request"));
  if (triggers.length === 0) problems.push(`${file}: it has no trigger`);
  if (JSON.stringify(top.permissions) !== '{"contents":"read"}')
    problems.push(`${file}: the permissions at the top must be contents: read`);
  if (usesSecrets(top)) problems.push(`${file}: a secret outside of a job is open to all of them`);
  if (mentionsMac(top)) problems.push(`${file}: the MacBook is chosen in runs-on and nowhere else`);
  for (const [name, job] of Object.entries(jobs))
    problems.push(...jobProblems(file, name, job, fromPullRequest));
  return problems;
}
