import preview from "../../.storybook/preview.tsx";
import { localeOf } from "./demo-text.ts";
import { Stage } from "./stage.tsx";

// The device frames load from Storybook itself, so these only work there, not in the test runner.
const meta = preview.meta({
  title: "Flows/1 Connect",
  component: Stage,
  tags: ["!test"],
  args: { devices: ["windows", "android"], locale: "ko", theme: "dark" },
  parameters: { controls: { disable: true } },
  render: ({ devices }, { globals }) => (
    <Stage {...{ devices }} locale={localeOf(globals)} theme={String(globals.theme)} />
  ),
});

export const PcAndPhone = meta.story({});
export const PcAndPc = meta.story({ args: { devices: ["windows", "macos"] } });
export const PcAndIphone = meta.story({ args: { devices: ["windows", "iphone"] } });
export const PhoneAndPhone = meta.story({ args: { devices: ["android", "iphone"] } });
