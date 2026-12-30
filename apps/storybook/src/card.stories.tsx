import { Button, Card } from "@sharely/ui";
import { expect } from "storybook/test";
import preview from "../.storybook/preview.tsx";
import { sampleText } from "./sample-text.ts";

const meta = preview.meta({
  title: "Components/Card",
  component: Card,
  parameters: { layout: "padded" },
});

export const Default = meta.story({
  render: (_, { globals }) => {
    const text = sampleText(globals);
    return (
      <Card className="max-w-90">
        <h3 className="font-semibold text-body">{text.cardTitle}</h3>
        <p className="mt-1 text-label text-muted">{text.cardBody}</p>
      </Card>
    );
  },
});

export const Interactive = meta.story({
  render: (_, { globals }) => {
    const text = sampleText(globals);
    return (
      <Card asChild interactive className="max-w-90">
        <button type="button">
          <span className="block font-semibold text-body">{text.cardTitle}</span>
          <span className="mt-1 block text-label text-muted">{text.cardBody}</span>
        </button>
      </Card>
    );
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.tab();
    await expect(canvas.getByRole("button")).toHaveFocus();
  },
});

export const Brand = meta.story({
  render: (_, { globals }) => {
    const text = sampleText(globals);
    return (
      <Card tone="brand" className="max-w-110">
        <h3 className="font-bold font-title text-title">{text.connectTitle}</h3>
        <p className="mt-2 max-w-72 text-body text-on-brand-card-muted">{text.connectBody}</p>
        <Button variant="primary" className="mt-5">
          {text.addDevice}
        </Button>
      </Card>
    );
  },
});
