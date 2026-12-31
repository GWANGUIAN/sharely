import { err, ok } from "@sharely/core";
import type { ScannerPort } from "@sharely/platform";
import * as z from "zod/mini";
import type { Native } from "../native/native.ts";

/** Enough for a code on a screen, and quick to look at. */
const LONGEST_SIDE = 960;

export interface Camera {
  scanner: ScannerPort;
  /** Shows the picture in this element while scanning. */
  attach(video: HTMLVideoElement | null): void;
}

/** The camera belongs to the page, which also shows it. Kotlin finds the code in its pictures. */
export function createCamera(native: Native): Camera {
  let video: HTMLVideoElement | null = null;
  let stream: MediaStream | null = null;
  const show = () => {
    if (video) video.srcObject = stream;
  };
  const attach = (element: HTMLVideoElement | null) => {
    video = element;
    show();
  };

  const scanner: ScannerPort = {
    async scan(signal) {
      let opened: MediaStream;
      try {
        opened = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } },
        });
      } catch {
        return err("denied"); // Also without a camera: the code can still be typed.
      }
      stream = opened;
      show();
      const canvas = new OffscreenCanvas(1, 1);
      try {
        while (!signal.aborted) {
          await nextFrame();
          const picture = video && brightnessOf(video, canvas);
          if (!picture) continue;
          const { pixels, width, height } = picture;
          const request = { do: "scan", width, height };
          const found = await native.call(request, z.nullable(z.string()), [pixels]);
          if (signal.aborted) break;
          if (found.ok && found.value.value !== null) return ok(found.value.value);
        }
        return err("cancelled");
      } finally {
        for (const track of opened.getTracks()) track.stop();
        if (stream === opened) stream = null;
        show();
      }
    },
  };
  return { scanner, attach };
}

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

/** How bright each point is. Null until the camera has a picture. */
function brightnessOf(video: HTMLVideoElement, canvas: OffscreenCanvas) {
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const { videoWidth, videoHeight } = video;
  if (!context || videoWidth === 0 || videoHeight === 0) return null;
  const scale = Math.min(1, LONGEST_SIDE / Math.max(videoWidth, videoHeight));
  const width = Math.round(videoWidth * scale);
  const height = Math.round(videoHeight * scale);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  context.drawImage(video, 0, 0, width, height);
  return { pixels: toBrightness(context.getImageData(0, 0, width, height).data), width, height };
}

/** The weights of ITU-R BT.601, in 1/256. */
export function toBrightness(rgba: Uint8ClampedArray): Uint8Array<ArrayBuffer> {
  const pixels = new Uint8Array(rgba.length / 4);
  for (let index = 0; index < pixels.length; index++) {
    const [red = 0, green = 0, blue = 0] = rgba.subarray(index * 4, index * 4 + 3);
    pixels[index] = (red * 77 + green * 150 + blue * 29) >> 8;
  }
  return pixels;
}
