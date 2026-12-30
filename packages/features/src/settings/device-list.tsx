import type { DeviceView } from "@sharely/client";
import { Avatar, Button, IconButton, ListRow } from "@sharely/ui";
import { Plus, Unplug } from "lucide-react";
import { useState } from "react";
import { devicePictures } from "../app/device-picture.ts";
import { useText } from "../locale.tsx";

export interface DeviceListProps {
  devices: readonly DeviceView[];
  /** Without a connection nobody knows which devices are on. */
  isOnline: boolean;
  onAdd: () => void;
  onRemove: (device: DeviceView) => Promise<void>;
}

export function DeviceList({ devices, isOnline, onAdd, onRemove }: DeviceListProps) {
  const text = useText();
  const [removing, setRemoving] = useState<DeviceView | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  if (removing) {
    const body =
      devices.length === 1
        ? "devices.removeLastBody"
        : removing.isSelf
          ? "devices.removeSelfBody"
          : "devices.removeBody";
    return (
      <section>
        <h3 role="alert" className="font-semibold text-heading">
          {text("devices.removeTitle", { device: removing.name })}
        </h3>
        <p className="mt-2 text-body text-muted">{text(body)}</p>
        <div className="mt-5 flex flex-wrap gap-2.5">
          <Button autoFocus disabled={isBusy} onClick={() => setRemoving(null)}>
            {text("common.cancel")}
          </Button>
          <Button
            variant="danger"
            loading={isBusy}
            onClick={async () => {
              setIsBusy(true);
              await onRemove(removing);
              setIsBusy(false);
              setRemoving(null);
            }}
          >
            {text("devices.removeAction")}
          </Button>
        </div>
      </section>
    );
  }
  const statusOf = (device: DeviceView) => {
    if (device.isSelf) return "devices.this";
    if (!isOnline) return "devices.unknown";
    return device.isOnline ? "devices.online" : "devices.offline";
  };
  return (
    <div className="flex flex-col gap-4">
      <ul className="-mx-3.5">
        {devices.map((device) => (
          <li key={device.deviceId}>
            <ListRow
              leading={
                <Avatar
                  device={devicePictures[device.kind]}
                  status={isOnline && (device.isOnline || device.isSelf) ? "online" : "offline"}
                />
              }
              title={device.name}
              description={text(statusOf(device))}
              trailing={
                <IconButton
                  label={text("devices.remove", { device: device.name })}
                  onClick={() => setRemoving(device)}
                >
                  <Unplug />
                </IconButton>
              }
            />
          </li>
        ))}
      </ul>
      <Button variant="primary" icon={<Plus />} onClick={onAdd}>
        {text("add.open")}
      </Button>
    </div>
  );
}
