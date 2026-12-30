import { Button, type ToastMessage, useToast } from "@sharely/ui";
import { expect, fn, screen, waitFor } from "storybook/test";
import preview from "../.storybook/preview.tsx";
import { sampleText } from "./sample-text.ts";

const meta = preview.meta({
  title: "Components/Toast",
  parameters: { layout: "padded" },
  args: { onRetry: fn() },
  argTypes: { onRetry: { table: { disable: true } } },
});

type Text = ReturnType<typeof sampleText>;

function ToastButtons({ text, onRetry }: { text: Text; onRetry: () => void }) {
  const showToast = useToast();
  const messages: ToastMessage[] = [
    { tone: "success", title: text.toastSent },
    { tone: "info", title: text.toastEmpty },
    { tone: "progress", title: text.toastProgress },
    {
      tone: "danger",
      title: text.toastFailed,
      description: text.toastFailedBody,
      action: { label: text.retry, hint: text.retryHint, onPress: onRetry },
    },
  ];
  return (
    <div className="flex min-h-96 flex-wrap items-start gap-3">
      {messages.map((message) => (
        <Button key={message.title} onClick={() => showToast(message)}>
          {message.title}
        </Button>
      ))}
    </div>
  );
}

export const Tones = meta.story({
  render: ({ onRetry }, { globals }) => (
    <ToastButtons text={sampleText(globals)} onRetry={onRetry} />
  ),
  play: async ({ args, canvas, globals, userEvent }) => {
    const text = sampleText(globals);
    await userEvent.click(canvas.getByRole("button", { name: text.toastSent }));
    await userEvent.click(canvas.getByRole("button", { name: text.toastFailed }));
    await userEvent.click(await screen.findByRole("button", { name: text.retry }));
    await expect(args.onRetry).toHaveBeenCalledOnce();
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: text.retry })).not.toBeInTheDocument(),
    );
  },
});
