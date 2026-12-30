import { ok } from "@sharely/core";
import { previewOf } from "@sharely/features";
import type { FileSource } from "@sharely/platform";

/** A file of any size without its bytes in memory. */
export function createDemoFile(name: string, mime: string, size: number): FileSource {
  return {
    ...{ name, mime, size },
    ref: `${name}-${crypto.randomUUID()}`,
    modifiedAt: 1,
    read: async (offset, length) => ok(new Uint8Array(Math.min(length, size - offset))),
  };
}

/** A real picture, so that the small preview is real as well. */
export async function createDemoPhoto(
  name: string,
): Promise<{ file: FileSource; preview: string }> {
  const canvas = new OffscreenCanvas(640, 480);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser cannot draw");
  const board = context.createLinearGradient(0, 0, 640, 480);
  board.addColorStop(0, "#f4f1ea");
  board.addColorStop(1, "#9fb8c8");
  context.fillStyle = board;
  context.fillRect(0, 0, 640, 480);
  context.strokeStyle = "#1f3a5f";
  context.lineWidth = 14;
  context.strokeRect(90, 90, 180, 120);
  context.strokeRect(370, 250, 180, 120);
  context.beginPath();
  context.moveTo(270, 150);
  context.lineTo(460, 150);
  context.lineTo(460, 250);
  context.stroke();
  const blob = await canvas.convertToBlob({ type: "image/jpeg" });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const file: FileSource = {
    ...{ name, mime: blob.type, size: bytes.length, ref: name, modifiedAt: 1 },
    read: async (offset, length) => ok(bytes.slice(offset, offset + length)),
  };
  return { file, preview: (await previewOf(file)) ?? "" };
}
