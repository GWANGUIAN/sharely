import { Button, Dialog, DialogClose, DialogContent, DialogTrigger, Input } from "@sharely/ui";
import { expect, screen, waitFor } from "storybook/test";
import preview from "../.storybook/preview.tsx";
import { sampleText } from "./sample-text.ts";

const meta = preview.meta({ title: "Components/Dialog", parameters: { layout: "padded" } });

export const Confirm = meta.story({
  render: (_, { globals }) => {
    const text = sampleText(globals);
    return (
      <Dialog>
        <DialogTrigger asChild>
          <Button>{text.remove}</Button>
        </DialogTrigger>
        <DialogContent
          title={text.dialogTitle}
          description={text.dialogBody}
          closeLabel={text.close}
          actions={
            <>
              <DialogClose asChild>
                <Button>{text.cancel}</Button>
              </DialogClose>
              <DialogClose asChild>
                <Button variant="danger">{text.remove}</Button>
              </DialogClose>
            </>
          }
        />
      </Dialog>
    );
  },
  play: async ({ canvas, globals, step, userEvent }) => {
    const text = sampleText(globals);
    const trigger = canvas.getByRole("button", { name: text.remove });
    await step("opens with the keyboard and focuses the first action", async () => {
      await userEvent.tab();
      await userEvent.keyboard("{Enter}");
      await expect(await screen.findByRole("dialog")).toHaveAccessibleName(text.dialogTitle);
      await waitFor(() => expect(screen.getByRole("button", { name: text.cancel })).toHaveFocus());
    });
    await step("keeps the focus inside", async () => {
      await userEvent.tab({ shift: true });
      await expect(screen.getByRole("button", { name: text.close })).toHaveFocus();
      await userEvent.tab();
      await expect(screen.getByRole("button", { name: text.cancel })).toHaveFocus();
    });
    await step("closes with Escape and returns the focus", async () => {
      await userEvent.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      await expect(trigger).toHaveFocus();
    });
  },
});

export const WithForm = meta.story({
  render: (_, { globals }) => {
    const text = sampleText(globals);
    return (
      <Dialog defaultOpen>
        <DialogContent
          title={text.renameTitle}
          closeLabel={text.close}
          actions={
            <>
              <DialogClose asChild>
                <Button>{text.cancel}</Button>
              </DialogClose>
              <Button variant="primary">{text.save}</Button>
            </>
          }
        >
          <Input
            label={text.deviceName}
            defaultValue={text.deviceNameValue}
            hint={text.deviceNameHint}
          />
        </DialogContent>
      </Dialog>
    );
  },
});
