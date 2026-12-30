import { Avatar, type AvatarProps, Button, IconButton, ListRow } from "@sharely/ui";
import { Plus, Unplug } from "lucide-react";
import { useState } from "react";
import { useText } from "../locale.tsx";

export interface ListedDevice {
  id: string;
  name: string;
  picture: AvatarProps["device"];
  online: boolean;
  thisDevice: boolean;
}

export interface DeviceListProps {
  devices: readonly ListedDevice[];
  onAdd: () => void;
  onRemove: (id: string) => void;
}

export function DeviceList({ devices, onAdd, onRemove }: DeviceListProps) {
  const text = useText();
  const [removing, setRemoving] = useState<ListedDevice | null>(null);

  if (removing) {
    const body =
      devices.length === 1
        ? "devices.removeLastBody"
        : removing.thisDevice
          ? "devices.removeSelfBody"
          : "devices.removeBody";
    return (
      <section>
        <h3 role="alert" className="font-semibold text-heading">
          {text("devices.removeTitle", { device: removing.name })}
        </h3>
        <p className="mt-2 text-body text-muted">{text(body)}</p>
        <div className="mt-5 flex flex-wrap gap-2.5">
          <Button autoFocus onClick={() => setRemoving(null)}>
            {text("common.cancel")}
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              onRemove(removing.id);
              setRemoving(null);
            }}
          >
            {text("devices.removeAction")}
          </Button>
        </div>
      </section>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <ul className="-mx-3.5">
        {devices.map((device) => (
          <li key={device.id}>
            <ListRow
              leading={
                <Avatar device={device.picture} status={device.online ? "online" : "offline"} />
              }
              title={device.name}
              description={text(
                device.thisDevice
                  ? "devices.this"
                  : device.online
                    ? "devices.online"
                    : "devices.offline",
              )}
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
