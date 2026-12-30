import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { Button } from "./button.tsx";

test("does not submit a form unless asked to", () => {
  expect(renderToStaticMarkup(<Button>OK</Button>)).toContain('type="button"');
});

test("a loading button stays focusable and keeps its name", () => {
  const html = renderToStaticMarkup(<Button loading>Send</Button>);
  expect(html).toContain('aria-disabled="true"');
  expect(html).not.toMatch(/\sdisabled=/);
  expect(html).toContain("Send");
});
