import {
  Avatar,
  Badge,
  Button,
  Card,
  Chip,
  EmptyState,
  IconButton,
  ListRow,
  Progress,
  ScrollArea,
  Skeleton,
  Tabs,
} from "@sharely/ui";
import {
  Check,
  Clock,
  Copy,
  File,
  Inbox,
  Pause,
  Pin,
  Plus,
  TriangleAlert,
  Type,
} from "lucide-react";
import { useState } from "react";
import { expect, fn } from "storybook/test";
import preview from "../.storybook/preview.tsx";
import { type SampleText, sampleText } from "./sample-text.ts";

const meta = preview.meta({ title: "Components/Lists", parameters: { layout: "padded" } });

function ChipExample({ text }: { text: SampleText }) {
  const [selected, setSelected] = useState<readonly string[]>([text.filterAll]);
  const chips = [
    { label: text.filterAll },
    { label: text.filterText, icon: <Type /> },
    { label: text.filterFile, icon: <File /> },
    { label: text.deviceLong },
  ];
  return (
    <div className="flex max-w-100 flex-wrap gap-2">
      {chips.map(({ label, icon }) => (
        <Chip
          key={label}
          icon={icon}
          selected={selected.includes(label)}
          onSelectedChange={(on) =>
            setSelected((current) =>
              on ? [...current, label] : current.filter((name) => name !== label),
            )
          }
        >
          {label}
        </Chip>
      ))}
      <Chip selected={false} disabled>
        {text.devicePhone}
      </Chip>
    </div>
  );
}

export const Chips = meta.story({
  render: (_, { globals }) => <ChipExample text={sampleText(globals)} />,
  play: async ({ canvas, globals, userEvent }) => {
    const chip = canvas.getByRole("button", { name: sampleText(globals).filterText });
    await userEvent.tab();
    await userEvent.tab();
    await expect(chip).toHaveFocus();
    await userEvent.keyboard(" ");
    await expect(chip).toHaveAttribute("aria-pressed", "true");
  },
});

export const Badges = meta.story({
  render: (_, { globals }) => {
    const text = sampleText(globals);
    return (
      <div className="flex flex-wrap gap-2">
        <Badge icon={<Clock />}>{text.waiting}</Badge>
        <Badge tone="accent">{text.isNew}</Badge>
        <Badge tone="success" icon={<Check />}>
          {text.delivered}
        </Badge>
        <Badge tone="warning" icon={<Clock />}>
          {text.expired}
        </Badge>
        <Badge tone="danger" icon={<TriangleAlert />}>
          {text.failed}
        </Badge>
        <Badge tone="coral" icon={<Pin />}>
          {text.urgent}
        </Badge>
      </div>
    );
  },
});

const onPress = fn();
const onCopy = fn();

export const Rows = meta.story({
  render: (_, { globals }) => {
    const text = sampleText(globals);
    return (
      <Card className="max-w-140 p-2!">
        <ul>
          <li>
            <ListRow
              leading={<Avatar device="laptop" status="online" />}
              title={text.cardTitle}
              description={text.cardBody}
              onPress={onPress}
              trailing={
                <IconButton label={text.copy} onClick={onCopy}>
                  <Copy />
                </IconButton>
              }
            />
          </li>
          <li>
            <ListRow
              leading={<Avatar device="phone" status="offline" />}
              title={text.fileRow}
              description={text.fileRowBody}
              trailing={
                <IconButton label={text.actions}>
                  <Pause />
                </IconButton>
              }
            >
              <Progress label={text.progress} value={62} />
            </ListRow>
          </li>
        </ul>
      </Card>
    );
  },
  play: async ({ canvas, globals, userEvent }) => {
    const text = sampleText(globals);
    onPress.mockClear();
    onCopy.mockClear();
    await userEvent.tab();
    await expect(canvas.getByRole("button", { name: text.cardTitle })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await userEvent.tab();
    await expect(canvas.getByRole("button", { name: text.copy })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect(onPress).toHaveBeenCalledOnce();
    await expect(onCopy).toHaveBeenCalledOnce();
  },
});

export const Avatars = meta.story({
  render: (_, { globals }) => {
    const text = sampleText(globals);
    return (
      <div className="flex items-center gap-4">
        <Avatar device="laptop" status="online" label={text.online} />
        <Avatar device="phone" status="offline" label={text.offline} />
        <Avatar device="desktop" />
        <Avatar device="tablet" size="sm" />
      </div>
    );
  },
});

export const Loading = meta.story({
  render: (_, { globals }) => {
    const text = sampleText(globals);
    return (
      <div className="flex max-w-100 flex-col gap-6">
        <Progress label={text.progress} value={62} />
        <Progress label={text.progress} value={null} />
        <section aria-busy="true" aria-label={text.loadingList} className="flex gap-3.5">
          <Skeleton shape="circle" className="size-11" />
          <div className="flex flex-1 flex-col gap-2 pt-1">
            <Skeleton className="w-3/5" />
            <Skeleton className="w-2/5" />
          </div>
        </section>
      </div>
    );
  },
  play: async ({ canvas }) => {
    const [known, unknown] = canvas.getAllByRole("progressbar");
    await expect(known).toHaveAttribute("aria-valuetext", "62%");
    await expect(unknown).not.toHaveAttribute("aria-valuenow");
  },
});

export const Empty = meta.story({
  render: (_, { globals }) => {
    const text = sampleText(globals);
    return (
      <EmptyState
        image={<Inbox />}
        title={text.emptyTitle}
        description={text.emptyBody}
        action={
          <Button variant="primary" icon={<Plus />}>
            {text.addDevice}
          </Button>
        }
      />
    );
  },
});

export const TabsStory = meta.story({
  name: "Tabs",
  render: (_, { globals }) => {
    const text = sampleText(globals);
    return (
      <Tabs
        className="max-w-100"
        label={text.settings}
        items={[
          { value: "general", label: text.tabGeneral, content: text.tabGeneralBody },
          { value: "shortcuts", label: text.tabShortcuts, content: text.tabShortcutsBody },
          { value: "devices", label: text.tabDevices, content: text.tabDevicesBody },
        ]}
      />
    );
  },
  play: async ({ canvas, globals, userEvent }) => {
    const text = sampleText(globals);
    await userEvent.tab();
    await userEvent.keyboard("{ArrowRight}");
    await expect(canvas.getByRole("tab", { name: text.tabShortcuts })).toHaveFocus();
    await expect(canvas.getByRole("tabpanel")).toHaveTextContent(text.tabShortcutsBody);
  },
});

export const Scroll = meta.story({
  render: (_, { globals }) => {
    const text = sampleText(globals);
    return (
      <ScrollArea label={text.history} className="h-48 max-w-80 rounded-card border border-line">
        <ol className="p-4">
          {Array.from({ length: 30 }, (_, index) => `${index + 1} ${text.historyItem}`).map(
            (item) => (
              <li key={item} className="py-1.5 text-body">
                {item}
              </li>
            ),
          )}
        </ol>
      </ScrollArea>
    );
  },
  play: async ({ canvas, globals, userEvent }) => {
    await userEvent.tab();
    await expect(canvas.getByRole("region", { name: sampleText(globals).history })).toHaveFocus();
  },
});
