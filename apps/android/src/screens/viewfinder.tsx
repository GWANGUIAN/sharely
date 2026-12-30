import type { Camera } from "../adapters/scanner.ts";

/** The live picture of the camera. The text next to it says what to do. */
export function Viewfinder({ camera }: { camera: Camera }) {
  return (
    <video
      ref={camera.attach}
      autoPlay
      muted
      playsInline
      className="absolute inset-0 size-full object-cover"
    />
  );
}
