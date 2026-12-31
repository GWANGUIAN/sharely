// Runs after `astro build`. The minifier can write `animation-timeline` into the `animation`
// shorthand, which browsers do not accept: the page then stands still, but only once it is built.
import { readdirSync, readFileSync } from "node:fs";
import { main } from "@sharely/admin";

const folder = new URL("../dist/_astro/", import.meta.url);

await main(async () => {
  const css = readdirSync(folder)
    .filter((name) => name.endsWith(".css"))
    .map((name) => readFileSync(new URL(name, folder), "utf8"))
    .join("\n");
  const [broken] = css.match(/[{;]animation:[^;}]*(?:view\(|scroll\(|\s--)[^;}]*/) ?? [];
  if (broken) throw new Error(`browsers will ignore this animation: ${broken.slice(1)}`);
  for (const timeline of ["view()", "--demo", "--preview"]) {
    if (!css.includes(`animation-timeline:${timeline}`)) {
      throw new Error(`nothing moves with the timeline ${timeline}`);
    }
  }
});
