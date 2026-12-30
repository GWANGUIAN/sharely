import { Logo, LogoMark } from "@sharely/ui";
import { expect } from "storybook/test";
import preview from "../.storybook/preview.tsx";

const meta = preview.meta({
  title: "Components/Logo",
  component: Logo,
  parameters: { layout: "padded" },
});

export const Default = meta.story({
  render: () => (
    <div className="flex flex-col items-start gap-8">
      <Logo className="h-14" />
      <Logo className="h-7" />
      <LogoMark className="size-12" />
    </div>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole("img", { name: "Sharely" })).toHaveLength(2);
  },
});
