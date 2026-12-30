import preview from "../../.storybook/preview.tsx";
import { localeOf } from "./demo-text.ts";
import { Stage } from "./stage.tsx";

// Only works inside Storybook, like the connection flow.
const meta = preview.meta({
  title: "Flows/2 Timeline",
  component: Stage,
  tags: ["!test"],
  args: { devices: ["windows", "android"], scene: "few", locale: "ko", theme: "dark" },
  parameters: { controls: { disable: true } },
  render: ({ devices, scene = "few" }, { globals }) => (
    <Stage {...{ devices, scene }} locale={localeOf(globals)} theme={String(globals.theme)} />
  ),
});

export const Few = meta.story({});
export const Empty = meta.story({ args: { scene: "empty" } });
export const EveryState = meta.story({ args: { scene: "states" } });
export const Thousand = meta.story({ args: { scene: "many" } });
