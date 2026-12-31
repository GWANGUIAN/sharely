import type { Camera } from "../adapters/scanner.ts";

/** One clear point. Otherwise Android draws a play button until the camera starts. */
const NOTHING = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

/** The live picture of the camera. The text next to it says what to do. */
export function Viewfinder({ camera }: { camera: Camera }) {
  return (
    <video
      ref={camera.attach}
      poster={NOTHING}
      autoPlay
      muted
      playsInline
      className="absolute inset-0 size-full object-cover"
    />
  );
}
