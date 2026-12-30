import { type OverlayState, type Overlays, parseOverlayAction } from "@sharely/features";
import { type Native, oneOf, run, system } from "./native/native.ts";

const ignored = oneOf(["unavailable"], "unavailable");

export interface OverlayLink {
  /** Sends what the small windows show, and passes back what is pressed in them. */
  follow(overlays: Overlays): void;
  /** Resolves once the last change is done. After closing the panel, the focus is back then. */
  settled(): Promise<void>;
}

export function linkOverlays(native: Native): OverlayLink {
  let last: Promise<unknown> = Promise.resolve();
  const send = (state: OverlayState) => {
    last = last.then(() => run(native, system({ do: "overlays", state }), ignored));
  };
  return {
    follow(overlays) {
      native.subscribe((event) => {
        const action = event.type === "overlay-action" ? parseOverlayAction(event.action) : null;
        if (action) overlays.act(action);
      });
      overlays.state.subscribe(() => send(overlays.state.get()));
      send(overlays.state.get());
    },
    async settled() {
      await last;
    },
  };
}
