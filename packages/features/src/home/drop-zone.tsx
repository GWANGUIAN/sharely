import { Upload } from "lucide-react";
import { type DragEvent, type ReactNode, useState } from "react";
import { useText } from "../locale.tsx";

interface DropZoneProps {
  /** Left out while there is no device to send to. */
  onDrop?: ((files: readonly File[]) => void) | undefined;
  children: ReactNode;
}

/** Takes files that are dropped anywhere on the screen. */
export function DropZone({ onDrop, children }: DropZoneProps) {
  const text = useText();
  const [over, setOver] = useState(false);
  const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes("Files");
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: dropping is an extra way, the file button does the same.
    <div
      className="flex flex-1 flex-col"
      onDragOver={(event) => {
        if (!hasFiles(event)) return;
        // Without this the browser opens the file instead of the app.
        event.preventDefault();
        if (onDrop) setOver(true);
        else event.dataTransfer.dropEffect = "none";
      }}
      onDragLeave={({ currentTarget, relatedTarget }) => {
        const isInside = relatedTarget instanceof Node && currentTarget.contains(relatedTarget);
        if (!isInside) setOver(false);
      }}
      onDrop={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        setOver(false);
        onDrop?.([...event.dataTransfer.files]);
      }}
    >
      {children}
      {over && (
        <div className="pointer-events-none fixed inset-3 z-50 grid place-items-center rounded-dialog border-2 border-accent-text border-dashed bg-scrim">
          <p className="flex items-center gap-3 rounded-card bg-raised px-6 py-4 font-semibold text-heading">
            <Upload aria-hidden="true" />
            {text("compose.drop")}
          </p>
        </div>
      )}
    </div>
  );
}
