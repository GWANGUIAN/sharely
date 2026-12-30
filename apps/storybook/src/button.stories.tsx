import { Button } from "@sharely/ui";
import { Plus, Send } from "lucide-react";
import { expect, fn } from "storybook/test";
import preview from "../.storybook/preview.tsx";
import { sampleText } from "./sample-text.ts";

const meta = preview.meta({
  title: "Components/Button",
  component: Button,
  parameters: { layout: "padded" },
});

export const Variants = meta.story({
  render: (_, { globals }) => {
    const text = sampleText(globals);
    return (
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="primary" icon={<Send />}>
          {text.send}
        </Button>
        <Button icon={<Plus />}>{text.addDevice}</Button>
        <Button variant="ghost">{text.details}</Button>
        <Button variant="danger">{text.remove}</Button>
      </div>
    );
  },
});

export const Sizes = meta.story({
  render: (_, { globals }) => {
    const text = sampleText(globals);
    return (
      <div className="flex flex-wrap items-center gap-3">
        {(["sm", "md", "lg"] as const).map((size) => (
          <Button key={size} variant="primary" size={size}>
            {text.send}
          </Button>
        ))}
      </div>
    );
  },
});

export const Disabled = meta.story({
  render: (_, { globals }) => {
    const text = sampleText(globals);
    return (
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="primary" disabled>
          {text.send}
        </Button>
        <Button disabled>{text.addDevice}</Button>
      </div>
    );
  },
});

export const Loading = meta.story({
  args: { variant: "primary", loading: true, onClick: fn() },
  render: (args, { globals }) => <Button {...args}>{sampleText(globals).send}</Button>,
  play: async ({ args, canvas, userEvent }) => {
    const button = canvas.getByRole("button");
    await userEvent.tab();
    await expect(button).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await userEvent.click(button);
    await expect(args.onClick).not.toHaveBeenCalled();
  },
});

export const LongText = meta.story({
  render: (_, { globals }) => (
    <div className="w-56">
      <Button variant="primary" icon={<Send />}>
        {sampleText(globals).longAction}
      </Button>
    </div>
  ),
});
