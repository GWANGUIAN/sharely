// Fails when importing one component pulls others into the bundle.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const INDEX = fileURLToPath(new URL("../src/index.ts", import.meta.url));
const ENTRY = "virtual:entry";

/** Bundles one import from this package and lists the files that end up in the result. */
async function filesBundledFor(name) {
  const { output } = await build({
    configFile: false,
    logLevel: "error",
    build: {
      write: false,
      rolldownOptions: {
        input: ENTRY,
        external: /^react(-dom)?(\/|$)/,
        preserveEntrySignatures: "strict",
      },
    },
    plugins: [
      {
        name: "entry",
        resolveId: (id) => (id === ENTRY ? id : null),
        load: (id) => (id === ENTRY ? `export { ${name} } from ${JSON.stringify(INDEX)};` : null),
      },
    ],
  });
  return output
    .flatMap((chunk) => (chunk.type === "chunk" ? Object.entries(chunk.modules) : []))
    .filter(([, module]) => module.renderedLength > 0)
    .map(([id]) => id.replaceAll("\\", "/"));
}

const matches = (files, pattern) =>
  [...new Set(files.flatMap((file) => file.match(pattern)?.[1] ?? []))].sort();
const ownFiles = (files) => matches(files, /\/packages\/ui\/src\/(.+)$/);
const libraries = (files) => matches(files, /.*\/node_modules\/((?:@[^/]+\/)?[^/]+)\//);

const [button, toggle] = await Promise.all(["Button", "Switch"].map(filesBundledFor));

assert.deepEqual(ownFiles(button), ["button.tsx", "cx.ts", "spinner.tsx"]);
assert.deepEqual(libraries(button), []);

assert.deepEqual(ownFiles(toggle), ["choice.tsx", "cx.ts", "switch.tsx"]);
const parts = libraries(toggle);
assert.ok(parts.includes("@radix-ui/react-switch"));
for (const other of ["@radix-ui/react-dialog", "@radix-ui/react-select", "lucide-react", "uqr"]) {
  assert.ok(!parts.includes(other), `Switch must not include ${other}`);
}
