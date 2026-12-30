import {
  Button,
  Card,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
  KeyCombo,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Sheet,
  SheetClose,
  SheetContent,
  SheetTrigger,
  Tooltip,
} from "@sharely/ui";
import { ClipboardPaste, Copy, Ellipsis, Pin, Trash2 } from "lucide-react";
import { expect, fireEvent, fn, screen, waitFor } from "storybook/test";
import preview from "../.storybook/preview.tsx";
import { openMenuA11y } from "./open-menu-a11y.ts";
import { sampleText } from "./sample-text.ts";

const meta = preview.meta({ title: "Components/Floating", parameters: { layout: "padded" } });

const onDelete = fn();

export const Dropdown = meta.story({
  parameters: openMenuA11y,
  render: (_, { globals }) => {
    const text = sampleText(globals);
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <IconButton label={text.more}>
            <Ellipsis />
          </IconButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem icon={<Copy />} trailing={<KeyCombo keys={["Ctrl", "C"]} />}>
            {text.copy}
          </DropdownMenuItem>
          <DropdownMenuItem icon={<Pin />} disabled>
            {text.pin}
          </DropdownMenuItem>
          <DropdownMenuItem>{text.longAction}</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem icon={<Trash2 />} tone="danger" onSelect={onDelete}>
            {text.delete}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  },
  play: async ({ canvas, globals, step, userEvent }) => {
    const text = sampleText(globals);
    const trigger = canvas.getByRole("button", { name: text.more });
    onDelete.mockClear();
    await step("opens on the first item and skips disabled ones", async () => {
      await userEvent.tab();
      await userEvent.keyboard("{Enter}");
      await waitFor(() =>
        expect(screen.getByRole("menuitem", { name: new RegExp(text.copy) })).toHaveFocus(),
      );
      await userEvent.keyboard("{ArrowDown}");
      await expect(screen.getByRole("menuitem", { name: text.longAction })).toHaveFocus();
    });
    await step("Escape closes and returns the focus", async () => {
      await userEvent.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
      await expect(trigger).toHaveFocus();
      await expect(onDelete).not.toHaveBeenCalled();
    });
    await step("End and Enter run the last item", async () => {
      await userEvent.keyboard("{Enter}");
      await screen.findByRole("menu");
      await userEvent.keyboard("{End}{Enter}");
      await expect(onDelete).toHaveBeenCalledOnce();
      await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    });
    await userEvent.keyboard("{Enter}");
    await screen.findByRole("menu");
  },
});

export const Context = meta.story({
  parameters: openMenuA11y,
  render: (_, { globals }) => {
    const text = sampleText(globals);
    return (
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <Card asChild interactive className="max-w-100">
            <button type="button">{text.cardTitle}</button>
          </Card>
        </ContextMenuTrigger>
        <ContextMenuContent>
          <ContextMenuItem icon={<Copy />}>{text.copy}</ContextMenuItem>
          <ContextMenuItem icon={<Pin />}>{text.pin}</ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem icon={<Trash2 />} tone="danger">
            {text.delete}
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
    );
  },
  play: async ({ canvas, globals, userEvent }) => {
    const text = sampleText(globals);
    // The browser sends this event for a right click and for the menu key.
    await fireEvent.contextMenu(canvas.getByRole("button"));
    await screen.findByRole("menu");
    await userEvent.keyboard("{ArrowDown}");
    await waitFor(() => expect(screen.getByRole("menuitem", { name: text.copy })).toHaveFocus());
  },
});

export const PopoverStory = meta.story({
  name: "Popover",
  render: (_, { globals }) => {
    const text = sampleText(globals);
    return (
      <Popover>
        <PopoverTrigger asChild>
          <Button>{text.why}</Button>
        </PopoverTrigger>
        <PopoverContent label={text.why} align="start">
          {text.whyBody}
        </PopoverContent>
      </Popover>
    );
  },
  play: async ({ canvas, globals, userEvent }) => {
    const text = sampleText(globals);
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    await expect(await screen.findByRole("dialog")).toHaveAccessibleName(text.why);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await expect(canvas.getByRole("button")).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await screen.findByRole("dialog");
  },
});

export const TooltipStory = meta.story({
  name: "Tooltip",
  render: (_, { globals }) => {
    const text = sampleText(globals);
    return (
      <Tooltip content={text.pasteTip} side="right">
        <IconButton label={text.pasteTip} variant="secondary">
          <ClipboardPaste />
        </IconButton>
      </Tooltip>
    );
  },
  play: async ({ globals, userEvent }) => {
    await userEvent.tab();
    await expect(await screen.findByRole("tooltip")).toHaveTextContent(
      sampleText(globals).pasteTip,
    );
  },
});

export const SheetStory = meta.story({
  name: "Sheet",
  render: (_, { globals }) => {
    const text = sampleText(globals);
    return (
      <Sheet>
        <SheetTrigger asChild>
          <Button>{text.open}</Button>
        </SheetTrigger>
        <SheetContent
          title={text.sheetTitle}
          description={text.sheetBody}
          closeLabel={text.close}
          actions={
            <>
              <SheetClose asChild>
                <Button>{text.share}</Button>
              </SheetClose>
              <SheetClose asChild>
                <Button variant="primary">{text.copy}</Button>
              </SheetClose>
            </>
          }
        >
          <p>{text.messageLong}</p>
        </SheetContent>
      </Sheet>
    );
  },
  play: async ({ canvas, globals, userEvent }) => {
    const text = sampleText(globals);
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    await expect(await screen.findByRole("dialog")).toHaveAccessibleName(text.sheetTitle);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await expect(canvas.getByRole("button")).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await screen.findByRole("dialog");
  },
});
