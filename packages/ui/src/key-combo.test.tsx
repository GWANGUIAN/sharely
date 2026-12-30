import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { KeyCombo } from "./key-combo.tsx";

test("marks up each key separately", () => {
  expect(renderToStaticMarkup(<KeyCombo keys={["Ctrl", "Shift", "C"]} />)).toBe(
    "<kbd><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>C</kbd></kbd>",
  );
});
