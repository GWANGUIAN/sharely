import { err, ok } from "@sharely/core";
import type { ScannerPort } from "@sharely/platform";

/** Enough for a code on a screen, and quick to look at. */
const LONGEST_SIDE = 800;

export interface Camera {
  scanner: ScannerPort;
  /** Shows the picture in this element while scanning. */
  attach(video: HTMLVideoElement | null): void;
}

/** Safari has no `BarcodeDetector`, so the page looks for the code itself. */
export function createCamera(): Camera {
  let video: HTMLVideoElement | null = null;
  let stream: MediaStream | null = null;
  const show = () => {
    if (video) video.srcObject = stream;
  };
  const scanner: ScannerPort = {
    async scan(signal) {
      let opened: MediaStream;
      const loading = loadDecoder();
      try {
        opened = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } },
        });
      } catch {
        return err("denied"); // Also without a camera: the code can still be typed.
      }
      stream = opened;
      show();
      const canvas = document.createElement("canvas");
      try {
        const read = await loading;
        while (!signal.aborted) {
          await nextFrame();
          const picture = video && pictureOf(video, canvas);
          const text = picture && read(picture);
          if (text) return ok(text);
        }
        return err("cancelled");
      } finally {
        for (const track of opened.getTracks()) track.stop();
        if (stream === opened) stream = null;
        show();
      }
    },
  };
  return {
    scanner,
    attach(element) {
      video = element;
      show();
    },
  };
}

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

/** Only loaded for the camera, so that the app starts without it. */
export async function loadDecoder(): Promise<(picture: ImageData) => string | null> {
  const { decodeQR } = await import("qr/decode.js");
  return ({ data, width, height }) => {
    try {
      return decodeQR({ data, width, height });
    } catch {
      return null; // It throws when there is no code in the picture.
    }
  };
}

/** Null until the camera has a picture. */
function pictureOf(video: HTMLVideoElement, canvas: HTMLCanvasElement): ImageData | null {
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
  return context.getImageData(0, 0, width, height);
}
