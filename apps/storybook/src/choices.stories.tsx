import { Checkbox, RadioGroup, Slider, Switch } from "@sharely/ui";
import { expect } from "storybook/test";
import preview from "../.storybook/preview.tsx";
import { sampleText } from "./sample-text.ts";

const meta = preview.meta({ title: "Components/Choices", parameters: { layout: "padded" } });

export const Switches = meta.story({
  render: (_, { globals }) => {
    const text = sampleText(globals);
    return (
      <div className="flex max-w-100 flex-col gap-3">
        <Switch label={text.launch} />
        <Switch label={text.autoReceive} description={text.autoReceiveBody} defaultChecked />
        <Switch label={text.launch} disabled />
      </div>
    );
  },
  play: async ({ canvas, globals, userEvent }) => {
    const text = sampleText(globals);
    const [first] = canvas.getAllByRole("switch", { name: text.launch });
    await userEvent.tab();
    await expect(first).toHaveFocus();
    await userEvent.keyboard(" ");
    await expect(first).toBeChecked();
    await userEvent.click(canvas.getAllByText(text.launch)[0] as HTMLElement);
    await expect(first).not.toBeChecked();
  },
});

export const Checkboxes = meta.story({
  render: (_, { globals }) => {
    const text = sampleText(globals);
    return (
      <div className="flex max-w-100 flex-col gap-1">
        <Checkbox label={text.selectAll} checked="indeterminate" />
        <Checkbox label={text.selectFile} defaultChecked />
        <Checkbox label={text.selectImage} description={text.cardBody} />
        <Checkbox label={text.deviceLong} disabled defaultChecked />
      </div>
    );
  },
  play: async ({ canvas, globals, userEvent }) => {
    const image = canvas.getByRole("checkbox", { name: sampleText(globals).selectImage });
    await userEvent.tab();
    await userEvent.tab();
    await userEvent.tab();
    await expect(image).toHaveFocus();
    await userEvent.keyboard(" ");
    await expect(image).toBeChecked();
  },
});

export const Radios = meta.story({
  render: (_, { globals }) => {
    const text = sampleText(globals);
    return (
      <RadioGroup
        className="max-w-100"
        label={text.theme}
        defaultValue="system"
        options={[
          { value: "system", label: text.themeSystem, description: text.themeSystemBody },
          { value: "dark", label: text.themeDark },
          { value: "light", label: text.themeLight, disabled: true },
        ]}
      />
    );
  },
  play: async ({ canvas, globals, userEvent }) => {
    const text = sampleText(globals);
    await expect(canvas.getByRole("radiogroup")).toHaveAccessibleName(text.theme);
    await userEvent.tab();
    await userEvent.keyboard("{ArrowDown}");
    const dark = canvas.getByRole("radio", { name: text.themeDark });
    await expect(dark).toHaveFocus();
    await expect(dark).toBeChecked();
  },
});

export const Sliders = meta.story({
  render: (_, { globals }) => {
    const text = sampleText(globals);
    const size = { min: 5, max: 100, step: 5, formatValue: (value: number) => `${value} MB` };
    return (
      <div className="flex max-w-100 flex-col gap-5">
        <Slider {...size} label={text.autoSize} defaultValue={25} />
        <Slider {...size} label={text.autoSize} defaultValue={60} disabled />
      </div>
    );
  },
  play: async ({ canvas, userEvent }) => {
    const slider = canvas.getAllByRole("slider")[0];
    await userEvent.tab();
    await expect(slider).toHaveFocus();
    await userEvent.keyboard("{ArrowRight}");
    await expect(slider).toHaveAttribute("aria-valuetext", "30 MB");
    await userEvent.keyboard("{End}");
    await expect(slider).toHaveAttribute("aria-valuetext", "100 MB");
  },
});
