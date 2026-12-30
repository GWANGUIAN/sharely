import type { FileSource } from "@sharely/platform";

/** Larger pictures take too long to open only for a small one. */
const MAX_BYTES = 30_000_000;
const EDGE = 160;
const QUALITY = 0.7;

/**
 * A small picture as base64url WebP, or JPEG where the browser cannot write WebP (Safari). Null when
 * the browser cannot open the picture: the item is then sent without one.
 */
export async function previewOf(file: FileSource): Promise<string | null> {
  if (!file.mime.startsWith("image/") || file.size > MAX_BYTES) return null;
  if (typeof createImageBitmap === "undefined" || typeof OffscreenCanvas === "undefined") {
    return null;
  }
  const bytes = await file.read(0, file.size);
  if (!bytes.ok) return null;
  try {
    const picture = await createImageBitmap(new Blob([bytes.value], { type: file.mime }));
    try {
      return await shrink(picture);
    } finally {
      picture.close();
    }
  } catch {
    return null; // HEIC, a damaged file, or no memory. The original is still sent.
  }
}

async function shrink(picture: ImageBitmap): Promise<string | null> {
  const scale = Math.min(1, EDGE / Math.max(picture.width, picture.height));
  const width = Math.max(1, Math.round(picture.width * scale));
  const height = Math.max(1, Math.round(picture.height * scale));
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.drawImage(picture, 0, 0, width, height);
  const webp = await canvas.convertToBlob({ type: "image/webp", quality: QUALITY });
  if (webp.type === "image/webp") return toBase64Url(webp);
  // JPEG has no transparent parts, and would show them black.
  context.globalCompositeOperation = "destination-over";
  context.fillStyle = "white";
  context.fillRect(0, 0, width, height);
  return toBase64Url(await canvas.convertToBlob({ type: "image/jpeg", quality: QUALITY }));
}

async function toBase64Url(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

/** Previews come from other devices. Only pictures of the two formats above are shown. */
export function previewUrl(preview: string | null): string | null {
  if (preview === null || !/^[\w-]+$/.test(preview)) return null;
  const mime = preview.startsWith("UklG")
    ? "image/webp"
    : preview.startsWith("_9j_")
      ? "image/jpeg"
      : null;
  if (!mime) return null;
  return `data:${mime};base64,${preview.replaceAll("-", "+").replaceAll("_", "/")}`;
}
