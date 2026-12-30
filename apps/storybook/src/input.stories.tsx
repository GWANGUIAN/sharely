import { Input } from "@sharely/ui";
import { Search } from "lucide-react";
import { expect } from "storybook/test";
import preview from "../.storybook/preview.tsx";
import { sampleText } from "./sample-text.ts";

const meta = preview.meta({
  title: "Components/Input",
  component: Input,
  args: { label: "Device name" },
  parameters: { layout: "padded" },
});

export const States = meta.story({
  render: (_, { globals }) => {
    const text = sampleText(globals);
    return (
      <div className="flex max-w-90 flex-col gap-6">
        <Input
          label={text.deviceName}
          defaultValue={text.deviceNameValue}
          hint={text.deviceNameHint}
        />
        <Input
          label={text.deviceName}
          defaultValue={text.deviceNameValue}
          error={text.deviceNameError}
        />
        <Input label={text.deviceName} defaultValue={text.deviceNameValue} disabled />
        <Input
          type="search"
          label={text.search}
          hideLabel
          placeholder={text.searchPlaceholder}
          icon={<Search />}
        />
      </div>
    );
  },
  play: async ({ canvas, globals }) => {
    const text = sampleText(globals);
    const [first, second] = canvas.getAllByRole("textbox", { name: text.deviceName });
    await expect(first).toHaveAccessibleDescription(text.deviceNameHint);
    await expect(second).toBeInvalid();
    await expect(second).toHaveAccessibleDescription(text.deviceNameError);
  },
});
