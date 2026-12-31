import {
  type OverlayAction,
  type OverlayState,
  parseOverlayState,
  type ShortcutOverlayProps,
} from "@sharely/features";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { type ComponentType, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { tameBrowser } from "./window/tame-browser.ts";

const act = (action: OverlayAction) => void invoke("overlay_action", { action });

interface OverlayWindowProps {
  state: OverlayState;
  Content: ComponentType<ShortcutOverlayProps>;
}

function OverlayWindow({ state, Content }: OverlayWindowProps) {
  const box = useRef<HTMLDivElement>(null);
  const size = useRef("");
  const [, setCount] = useState(0);

  // Rust makes the window exactly this large and shows it. While it is hidden the page draws no
  // frames, so this cannot wait for one.
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const place = () => {
      const { width, height } = element.getBoundingClientRect();
      size.current = `${width} ${height}`;
      void invoke("overlay_layout", { width: Math.ceil(width), height: Math.ceil(height) });
    };
    place();
    // An answer can get longer when the person asks for more.
    const observer = new ResizeObserver(() => {
      const { width, height } = element.getBoundingClientRect();
      if (size.current !== `${width} ${height}`) setCount((count) => count + 1);
    });
    observer.observe(element);
    return () => observer.disconnect();
  });
  return (
    <div ref={box} className="absolute w-max p-3">
      <Content state={state} onAction={act} />
    </div>
  );
}

/** One of the small windows over other apps. The main window decides what it shows. */
export async function openOverlay(
  part: "hud" | "panel" | "preview",
  Content: OverlayWindowProps["Content"],
) {
  const element = document.getElementById("root");
  if (!element) throw new Error("the page has no root");
  const root = createRoot(element);
  const show = (value: unknown) => {
    const state = parseOverlayState(value);
    root.render(state?.[part] ? <OverlayWindow {...{ state, Content }} /> : null);
  };
  tameBrowser(document);
  await listen("overlay", ({ payload }) => show(payload));
  show(await invoke("overlay_state"));
}
