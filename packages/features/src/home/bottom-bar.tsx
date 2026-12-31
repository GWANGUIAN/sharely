import type { DeviceView } from "@sharely/client";
import { useEffect, useRef } from "react";
import type { AppContext } from "../app/context.ts";
import { useScrollElement } from "../app/scroll-area.tsx";
import type { Space } from "../state/space.ts";
import { Composer } from "./composer.tsx";

interface BottomBarProps {
  app: AppContext;
  space: Space;
  recipients: readonly DeviceView[];
  onSent: () => void;
}

/** Stays at the bottom while the items scroll. */
export function BottomBar({ app, space, recipients, onSent }: BottomBarProps) {
  const bar = useRef<HTMLDivElement>(null);
  const { sending } = space;
  const scroller = useScrollElement();

  // Toasts and the focus ring of a row must not end up behind the bar.
  useEffect(() => {
    if (!bar.current) return;
    const { style } = document.documentElement;
    const scrolled = (scroller ?? document.documentElement).style;
    const observer = new ResizeObserver(([entry]) => {
      const height = `${entry?.borderBoxSize[0]?.blockSize ?? 0}px`;
      style.setProperty("--toast-lift", height);
      scrolled.setProperty("scroll-padding-bottom", height);
    });
    observer.observe(bar.current);
    return () => {
      observer.disconnect();
      style.removeProperty("--toast-lift");
      scrolled.removeProperty("scroll-padding-bottom");
    };
  }, [scroller]);

  return (
    <div ref={bar} className="sticky bottom-0 z-20 border-line border-t bg-surface">
      <div className="mx-auto max-w-190 px-4 pt-2 pb-[max(16px,env(safe-area-inset-bottom))]">
        <Composer
          recipients={recipients.map(({ deviceId, name }) => ({ id: deviceId, name }))}
          onSendText={async (text, to) => {
            const isSent = await sending.send(text, to);
            if (isSent) onSent();
            return isSent;
          }}
          onPickFiles={(to) => void sending.pickFiles(to)}
          onSendFiles={(files, to) => void sending.sendWebFiles(files, to)}
          asksForClipboard={app.ports.capabilities.clipboardAsks}
          {...(space.shortcuts ? {} : { onSendClipboard: (to) => void sending.sendClipboard(to) })}
        />
      </div>
    </div>
  );
}
