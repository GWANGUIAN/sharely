import { useText } from "@sharely/features";
import { Copy, Minus, Square, X } from "lucide-react";
import { type ComponentProps, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type Native, oneOf, run, system } from "../native/native.ts";

const ignored = oneOf(["unavailable"], "unavailable");

interface MacTitleBarProps {
  native: Native;
  wasFullScreen: boolean;
}

/** The buttons are those of the system. In full screen they come with the menu bar. */
export function MacTitleBar({ native, wasFullScreen }: MacTitleBarProps) {
  const [isFullScreen, setFullScreen] = useState(wasFullScreen);
  useEffect(
    () =>
      native.subscribe((event) => {
        if (event.type === "size") setFullScreen(event.isFullScreen);
      }),
    [native],
  );
  useLayoutEffect(() => {
    document.documentElement.style.setProperty("--title-bar", isFullScreen ? "0px" : MAC_TITLE_BAR);
  }, [isFullScreen]);
  return (
    <header
      data-tauri-drag-region=""
      className="pointer-events-auto h-(--title-bar) shrink-0 select-none"
    />
  );
}

/** The buttons of the system are in its middle: `BUTTONS` in `system/macos/windows.rs`. */
const MAC_TITLE_BAR = "40px";

interface TitleBarProps {
  native: Native;
  wasMaximized: boolean;
}

/** The frame of the window. The system does the rest: moving, snapping and changing the size. */
export function TitleBar({ native, wasMaximized }: TitleBarProps) {
  const text = useText();
  const [isMaximized, setMaximized] = useState(wasMaximized);
  const [pointer, setPointer] = useState<"hover" | "press" | "leave">("leave");
  const maximize = useRef<HTMLButtonElement>(null);
  const ask = (request: "minimize" | "toggle-maximize" | "close") => () =>
    void run(native, system({ do: request }), ignored);

  useEffect(
    () =>
      native.subscribe((event) => {
        if (event.type === "size") setMaximized(event.isMaximized);
        if (event.type === "maximize-button") setPointer(event.state);
      }),
    [native],
  );
  usePlace(native, maximize);

  return (
    <header
      data-tauri-drag-region=""
      // Dialogs turn the pointer off for everything else, but a window can always be moved.
      className="pointer-events-auto flex h-(--title-bar) shrink-0 select-none justify-end"
    >
      <CaptionButton label={text("window.minimize")} onClick={ask("minimize")}>
        <Minus />
      </CaptionButton>
      <CaptionButton
        ref={maximize}
        label={text(isMaximized ? "window.restore" : "window.maximize")}
        data-pointer={pointer}
        onClick={ask("toggle-maximize")}
      >
        {isMaximized ? <Copy className="-scale-x-100" /> : <Square />}
      </CaptionButton>
      <CaptionButton label={text("window.close")} onClick={ask("close")} isClose>
        <X />
      </CaptionButton>
    </header>
  );
}

/**
 * Windows shows its snap layouts only over a button that it knows. So Rust puts an invisible one
 * over ours, and tells what the pointer does there.
 */
function usePlace(native: Native, button: { readonly current: HTMLElement | null }) {
  useLayoutEffect(() => {
    let last = "";
    const place = () => {
      const box = button.current?.getBoundingClientRect();
      if (!box) return;
      const scale = window.devicePixelRatio;
      const area = [box.left, box.top, box.width, box.height].map((side) =>
        Math.round(side * scale),
      );
      if (String(area) === last) return;
      last = String(area);
      void run(native, system({ do: "place-maximize-button", area }), ignored);
    };
    place();
    // Also comes when the window moves to a screen with another scale.
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [native, button]);
}

interface CaptionButtonProps extends ComponentProps<"button"> {
  label: string;
  isClose?: boolean;
}

function CaptionButton({ label, isClose = false, children, ...props }: CaptionButtonProps) {
  const colors = isClose
    ? "hover:bg-danger hover:text-on-danger active:bg-danger active:text-on-danger"
    : "hover:bg-raised-hover active:bg-raised data-[pointer=hover]:bg-raised-hover data-[pointer=press]:bg-raised";
  return (
    <button
      {...props}
      type="button"
      aria-label={label}
      className={`grid w-11.5 place-items-center text-ink -outline-offset-2 focus-visible:outline-2 focus-visible:outline-focus ${colors}`}
    >
      <span aria-hidden="true" className="*:size-4">
        {children}
      </span>
    </button>
  );
}
