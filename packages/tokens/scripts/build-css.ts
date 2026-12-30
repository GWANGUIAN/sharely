import { readFileSync, writeFileSync } from "node:fs";
import { buildThemeCss } from "../src/theme-css.ts";

const file = new URL("../theme.css", import.meta.url);
const css = buildThemeCss();

if (!process.argv.includes("--check")) {
  writeFileSync(file, css);
} else if (readFileSync(file, "utf8") !== css) {
  console.error("theme.css is out of date. Run `pnpm --filter @sharely/tokens css`.");
  process.exitCode = 1;
}
