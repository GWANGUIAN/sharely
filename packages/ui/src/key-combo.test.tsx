import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { KeyCombo } from "./key-combo.tsx";

test("marks up each key separately", () => {
  const html = renderToStaticMarkup(<KeyCombo keys={["Ctrl", "Shift", "C"]} />);
  expect(html.replace(/ class="[^"]*"/g, "")).toBe(
    "<kbd><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>C</kbd></kbd>",
  );
});
