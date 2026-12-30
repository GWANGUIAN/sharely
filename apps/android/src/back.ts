import type { AppCore } from "@sharely/features";
import { ignored, type Native, run } from "./native/native.ts";

/** What Escape closes on a computer. */
const OPEN = "[role=dialog], [role=alertdialog], [role=menu], [role=listbox]";

/** The back gesture closes what is open, goes a step back, or leaves the app. */
export function followBack(native: Native, app: AppCore, page: Document): void {
  native.subscribe(({ type }) => {
    if (type !== "back") return;
    if (page.querySelector(OPEN)) {
      const target = page.activeElement ?? page.body;
      const key = { key: "Escape", code: "Escape", bubbles: true, cancelable: true };
      target.dispatchEvent(new KeyboardEvent("keydown", key));
      return;
    }
    const phase = app.phase.get();
    if (phase.step === "start") {
      const { step } = phase.start.state.get();
      if (step === "scan" || step === "recover") return phase.start.back();
    }
    void run(native, { do: "leave" }, ignored);
  });
}
