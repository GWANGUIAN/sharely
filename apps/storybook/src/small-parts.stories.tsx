import { DotBackground, IconButton, KeyCombo, QrCode, Spinner } from "@sharely/ui";
import { Pause, Settings } from "lucide-react";
import preview from "../.storybook/preview.tsx";
import { sampleText } from "./sample-text.ts";

const meta = preview.meta({ title: "Components/Small parts", parameters: { layout: "padded" } });

export const IconButtons = meta.story({
  render: (_, { globals }) => {
    const text = sampleText(globals);
    return (
      <div className="flex flex-wrap items-center gap-3">
        <IconButton label={text.settings}>
          <Settings />
        </IconButton>
        <IconButton label={text.settings} variant="secondary" size="sm">
          <Settings />
        </IconButton>
        <IconButton label={text.sending} variant="primary" size="lg">
          <Pause />
        </IconButton>
        <IconButton label={text.sending} variant="secondary" loading>
          <Pause />
        </IconButton>
        <IconButton label={text.settings} variant="secondary" disabled>
          <Settings />
        </IconButton>
      </div>
    );
  },
});

export const Keys = meta.story({
  render: () => (
    <div className="flex flex-col items-start gap-3">
      <KeyCombo keys={["Ctrl", "Shift", "C"]} />
      <KeyCombo keys={["⌘", "Shift", "Space"]} />
    </div>
  ),
});

export const Qr = meta.story({
  render: (_, { globals }) => (
    <QrCode value="https://app.sharely.stream/pair#example" label={sampleText(globals).qr} />
  ),
});

export const DotsAndSpinner = meta.story({
  render: () => (
    <DotBackground className="grid h-60 place-items-center rounded-card border border-line text-accent-text">
      <Spinner />
    </DotBackground>
  ),
});
