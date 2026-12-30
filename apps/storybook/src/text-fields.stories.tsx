import { OtpInput, type OtpInputProps, Select, Textarea } from "@sharely/ui";
import { useState } from "react";
import { expect, fn, screen, waitFor } from "storybook/test";
import preview from "../.storybook/preview.tsx";
import { openMenuA11y } from "./open-menu-a11y.ts";
import { sampleText } from "./sample-text.ts";

const meta = preview.meta({ title: "Components/Text fields", parameters: { layout: "padded" } });

export const Textareas = meta.story({
  render: (_, { globals }) => {
    const text = sampleText(globals);
    return (
      <div className="flex max-w-100 flex-col gap-5">
        <Textarea label={text.message} placeholder={text.messagePlaceholder} />
        <Textarea label={text.message} defaultValue={text.messageLong} />
        <Textarea label={text.message} defaultValue={text.messageLong} error={text.messageError} />
        <Textarea label={text.message} placeholder={text.messagePlaceholder} disabled />
      </div>
    );
  },
});

function OtpExample(props: Omit<OtpInputProps, "value" | "onValueChange">) {
  const [value, setValue] = useState("");
  return <OtpInput {...props} value={value} onValueChange={setValue} />;
}

const onComplete = fn();

export const Otp = meta.story({
  render: (_, { globals }) => {
    const text = sampleText(globals);
    return <OtpExample label={text.code} hint={text.codeHint} onComplete={onComplete} />;
  },
  play: async ({ canvas, step, userEvent }) => {
    const input = canvas.getByRole("textbox");
    onComplete.mockClear();
    await step("types digits only and reports the end once", async () => {
      await userEvent.tab();
      await expect(input).toHaveFocus();
      await userEvent.keyboard("12a34");
      await expect(input).toHaveValue("1234");
      await userEvent.keyboard("567");
      await expect(input).toHaveValue("123456");
      await expect(onComplete).toHaveBeenCalledExactlyOnceWith("123456");
    });
    await step("deletes from the end, wherever the caret was moved", async () => {
      await userEvent.keyboard("{ArrowLeft}{ArrowLeft}{Backspace}{Backspace}");
      await expect(input).toHaveValue("1234");
    });
    await step("a pasted code with a space replaces everything", async () => {
      await userEvent.paste("987 654");
      await expect(input).toHaveValue("987654");
      await userEvent.paste("no digits");
      await expect(input).toHaveValue("987654");
    });
  },
});

export const OtpStates = meta.story({
  render: (_, { globals }) => {
    const text = sampleText(globals);
    const fixed = { value: "123456", onValueChange: () => undefined };
    return (
      <div className="flex flex-col gap-6">
        <OtpInput {...fixed} label={text.code} error={text.codeError} />
        <OtpInput {...fixed} label={text.code} hint={text.codeHint} disabled />
      </div>
    );
  },
});

export const Selects = meta.story({
  parameters: openMenuA11y,
  render: (_, { globals }) => {
    const text = sampleText(globals);
    const options = [
      { value: "day", label: text.keepDay },
      { value: "week", label: text.keepWeek },
      { value: "month", label: text.keepMonth, disabled: true },
      { value: "forever", label: text.keepForever },
    ];
    return (
      <div className="flex max-w-80 flex-col gap-5">
        <Select label={text.keep} options={options} defaultValue="day" />
        <Select
          label={text.keep}
          options={options}
          defaultValue="forever"
          error={text.deviceNameError}
        />
        <Select label={text.keep} options={options} placeholder={text.keepDay} disabled />
      </div>
    );
  },
  play: async ({ canvas, globals, userEvent }) => {
    const text = sampleText(globals);
    const select = canvas.getAllByRole("combobox")[0];
    await userEvent.tab();
    await expect(select).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await screen.findByRole("listbox");
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await waitFor(() => expect(select).toHaveTextContent(text.keepWeek));
    await waitFor(() => expect(screen.queryByRole("listbox")).not.toBeInTheDocument());
    await expect(select).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await screen.findByRole("listbox");
  },
});
