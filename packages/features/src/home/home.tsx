import type { DeviceView } from "@sharely/client";
import type { FileSource } from "@sharely/platform";
import { Button, IconButton, Logo, Sheet, SheetContent } from "@sharely/ui";
import { MonitorSmartphone, Settings, WifiOff } from "lucide-react";
import { useEffect, useState } from "react";
import type { AppContext } from "../app/context.ts";
import { useScrollElement } from "../app/scroll-area.tsx";
import { useNow, useValue } from "../hooks.ts";
import { useText } from "../locale.tsx";
import { DeviceList } from "../settings/device-list.tsx";
import { LazySettings, preloadSettings } from "../settings/lazy-settings.tsx";
import type { Space } from "../state/space.ts";
import type { Status } from "../state/status.ts";
import { Timeline } from "../timeline/timeline.tsx";
import { Banners } from "./banners.tsx";
import { BottomBar } from "./bottom-bar.tsx";
import { DropZone } from "./drop-zone.tsx";
import { InvitePanel } from "./invite-panel.tsx";
import { OfferedItem } from "./offered-item.tsx";
import { useEntryActions } from "./use-entry-actions.ts";
import { Welcome } from "./welcome.tsx";

export interface HomeProps {
  app: AppContext;
  space: Space;
}

type Panel = "devices" | "add" | "settings";

/** Nothing goes out any more until this device connects again. Its items can still be read. */
const isShutOut = (status: Status) =>
  status.step === "stopped" && (status.reason === "removed" || status.reason === "untrusted");

export function Home({ app, space }: HomeProps) {
  const devices = useValue(space.devices);
  const entries = useValue(space.entries);
  const arrival = useValue(space.arrival);
  const { step } = useValue(space.inviting.state);
  const isOut = isShutOut(useValue(space.status));
  const [panel, setPanel] = useState<Panel | null>(null);
  const others = devices.filter(({ isSelf }) => !isSelf);
  // The new device is in the list a moment before it is done. The panel for it must stay till then.
  const isAlone = others.length === 0 || (panel === null && step === "adding" && !arrival);

  // The panel for adding has done its work.
  useEffect(() => {
    if (arrival) setPanel(null);
  }, [arrival]);

  useEffect(preloadSettings, []);

  const scroller = useScrollElement();
  const scrollToTop = () => (scroller ?? window).scrollTo(0, 0);
  const dropFiles = (files: readonly FileSource[]) => {
    void space.sending.sendFiles(files, "all");
    scrollToTop();
  };
  return (
    <DropZone port={app.ports.fileDrops} onDrop={isAlone || isOut ? undefined : dropFiles}>
      <main className="mx-auto flex w-full max-w-190 flex-1 flex-col gap-4 px-4 py-4">
        <Header {...{ space, devices }} onOpen={setPanel} />
        <Banners {...{ app, space }} />
        <OfferedItem {...{ app, space }} />
        {!isOut && <Welcome {...{ app, space, devices, isAlone, arrival }} />}
        {(entries.length > 0 || !(isAlone || isOut)) && <Items {...{ app, space }} />}
      </main>
      {!isAlone && !isOut && (
        <BottomBar {...{ app, space }} recipients={others} onSent={scrollToTop} />
      )}
      <Panels {...{ app, space, devices, panel }} onChange={setPanel} />
    </DropZone>
  );
}

interface HeaderProps {
  space: Space;
  devices: readonly DeviceView[];
  onOpen: (panel: Panel) => void;
}

function Header({ space, devices, onOpen }: HeaderProps) {
  const text = useText();
  const { step } = useValue(space.status);
  const isOff = step === "offline" || step === "stopped";
  return (
    <div className="flex min-h-11 items-center gap-3">
      <h1>
        <Logo className="h-8" />
      </h1>
      <div className="ml-auto flex items-center gap-1">
        <Button
          size="sm"
          variant="ghost"
          icon={isOff ? <WifiOff /> : <MonitorSmartphone />}
          aria-label={text("devices.open", { count: devices.length })}
          onClick={() => onOpen("devices")}
        >
          {isOff ? text("home.offline") : text("home.devices", { count: devices.length })}
        </Button>
        <IconButton label={text("settings.title")} onClick={() => onOpen("settings")}>
          <Settings />
        </IconButton>
      </div>
    </div>
  );
}

function Items({ app, space }: HomeProps) {
  const text = useText();
  const entries = useValue(space.entries);
  const copiedId = useValue(space.copiedId);
  const highlightedId = useValue(space.highlightedId);
  const now = useNow(app.ports.client.clock);
  const actions = useEntryActions(space);
  const { keepsFilesInside } = app.ports.capabilities;
  return (
    <Timeline
      {...{ entries, now, copiedId, highlightedId, actions, keepsFilesInside }}
      emptyAction={
        // Phones show their big button below, and it says the same.
        space.shortcuts && (
          <Button onClick={() => document.querySelector("textarea")?.focus()}>
            {text("compose.write")}
          </Button>
        )
      }
    />
  );
}

interface PanelsProps extends HomeProps {
  devices: readonly DeviceView[];
  panel: Panel | null;
  onChange: (panel: Panel | null) => void;
}

const panelTitles = {
  add: "add.title",
  devices: "devices.title",
  settings: "settings.title",
} as const;

function Panels({ app, space, devices, panel, onChange }: PanelsProps) {
  const text = useText();
  const { step } = useValue(space.status);
  return (
    <Sheet open={panel !== null} onOpenChange={(isOpen) => !isOpen && onChange(null)}>
      <SheetContent title={text(panelTitles[panel ?? "devices"])} closeLabel={text("common.close")}>
        {panel === "add" && <InvitePanel {...{ app, space }} />}
        {panel === "devices" && (
          <DeviceList
            devices={devices}
            isOnline={step === "online"}
            // Alone, the first screen shows it already, and there can only be one code.
            onAdd={() => onChange(devices.length === 1 ? null : "add")}
            onRemove={space.removeDevice}
          />
        )}
        {panel === "settings" && <LazySettings {...{ app, space }} />}
      </SheetContent>
    </Sheet>
  );
}
