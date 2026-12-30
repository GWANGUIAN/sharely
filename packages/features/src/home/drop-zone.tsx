import type { FileDropPort, FileSource } from "@sharely/platform";
import { Upload } from "lucide-react";
import { type DragEvent, type ReactNode, useEffect, useEffectEvent, useState } from "react";
import { useText } from "../locale.tsx";
import { sourceOfFile } from "../state/web-file.ts";

interface DropZoneProps {
  /** Left out while there is no device to send to. */
  onDrop?: ((files: readonly FileSource[]) => void) | undefined;
  /** Tells about dropped files instead of the page. */
  port: FileDropPort | null;
  children: ReactNode;
}

/** Takes files that are dropped anywhere on the screen. */
export function DropZone({ onDrop, port, children }: DropZoneProps) {
  const text = useText();
  const [over, setOver] = useState(false);
  const take = useEffectEvent((files: readonly FileSource[]) => {
    if (files.length > 0) onDrop?.(files);
  });
  const canDrop = useEffectEvent(() => onDrop !== undefined);
  useEffect(
    () =>
      port?.subscribe((event) => {
        setOver(event.kind === "over" && canDrop());
        if (event.kind === "dropped") take(event.files);
      }),
    [port],
  );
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
        take([...event.dataTransfer.files].map(sourceOfFile));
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
