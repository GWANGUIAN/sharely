// Fails when a component uses a colour that is not a token.
import { globSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const COLOR = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/gi;

const found = globSync("src/**/*.{ts,tsx,css}", { cwd: root }).flatMap((file) =>
  readFileSync(`${root}/${file}`, "utf8")
    .split("\n")
    .flatMap((line, index) =>
      (line.match(COLOR) ?? []).map((color) => `${file}:${index + 1}: ${color}`),
    ),
);

for (const line of found) console.error(line);
if (found.length > 0) process.exitCode = 1;
