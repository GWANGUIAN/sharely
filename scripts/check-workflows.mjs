// Fails when a workflow breaks a rule of scripts/workflow-rules.mjs.
import { readdirSync, readFileSync } from "node:fs";
import { workflowProblems } from "./workflow-rules.mjs";

const folder = new URL("../.github/workflows/", import.meta.url);
const files = readdirSync(folder).filter((name) => /\.ya?ml$/.test(name));
const problems = files.flatMap((file) =>
  workflowProblems(file, readFileSync(new URL(file, folder), "utf8")),
);

for (const problem of problems) console.error(problem);
if (problems.length > 0) process.exitCode = 1;
else console.log(`Workflow rules: ${files.length} workflows OK`);
