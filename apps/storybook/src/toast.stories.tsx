import { Button, type ToastMessage, useToast } from "@sharely/ui";
import { expect, fn, screen, waitFor } from "storybook/test";
import preview from "../.storybook/preview.tsx";
import { sampleText } from "./sample-text.ts";

const meta = preview.meta({
  title: "Components/Toast",
  parameters: { layout: "padded" },
  args: { onRetry: fn(), onClose: fn() },
  argTypes: { onRetry: { table: { disable: true } }, onClose: { table: { disable: true } } },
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

function CountedToasts({ onClose }: { onClose: (name: string) => void }) {
  const showToast = useToast();
  const show = (title: string) => showToast({ title, onClose: () => onClose(title) });
  return (
    <div className="flex min-h-96 items-start gap-3">
      {["1", "2", "3", "4"].map((name) => (
        <Button key={name} onClick={() => show(name)}>
          {name}
        </Button>
      ))}
    </div>
  );
}

/** Deleting waits for this, so it has to come once for every toast, also for one without room. */
export const TellsWhenGone = meta.story({
  render: ({ onClose }) => <CountedToasts onClose={onClose} />,
  play: async ({ args, canvas, userEvent }) => {
    for (const name of ["1", "2", "3", "4"]) {
      await userEvent.click(canvas.getByRole("button", { name }));
    }
    await expect(args.onClose).toHaveBeenCalledExactlyOnceWith("1");
    for (let left = 3; left > 0; left--) {
      const [close] = await screen.findAllByRole("button", { name: /^(닫기|Close)$/ });
      if (!close) throw new Error("There is no toast");
      await userEvent.click(close);
      await waitFor(() => expect(args.onClose).toHaveBeenCalledTimes(5 - left));
    }
  },
});
