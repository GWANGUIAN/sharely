import { useNow, useValue } from "../hooks.ts";
import { QuickPanel } from "../shortcuts/quick-panel.tsx";
import { ShareHud } from "../shortcuts/share-hud.tsx";
import type { AppCore } from "../state/app.ts";
import type { ShortcutRunner } from "../state/shortcuts.ts";
import type { Space } from "../state/space.ts";
import { AppLocale } from "./app-locale.tsx";

export interface ShortcutOverlayProps {
  app: AppCore;
}

/** Null on phones, and until this device is in a space. */
function useSpace(app: AppCore): { space: Space; runner: ShortcutRunner } | null {
  const phase = useValue(app.phase);
  if (phase.step !== "home" || !phase.space.shortcuts) return null;
  return { space: phase.space, runner: phase.space.shortcuts };
}

/** The answer to a shortcut. Goes away by itself, but not under the pointer or the focus. */
export function ShortcutHud({ app }: ShortcutOverlayProps) {
  const open = useSpace(app);
  return (
    open && (
      <AppLocale app={app}>
        <Hud runner={open.runner} />
      </AppLocale>
    )
  );
}

function Hud({ runner }: { runner: ShortcutRunner }) {
  const hud = useValue(runner.hud);
  if (!hud) return null;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: only keeps the message on the screen.
    <div
      key={hud.id}
      onMouseEnter={runner.holdHud}
      onMouseLeave={runner.releaseHud}
      onFocus={runner.holdHud}
      onBlur={runner.releaseHud}
    >
      <ShareHud
        message={hud.message}
        onSendOnce={() => void runner.sendOnce()}
        onYield={(app) => void runner.yieldTo(app)}
      />
    </div>
  );
}

/** The window for earlier items. */
export function ShortcutItems({ app }: ShortcutOverlayProps) {
  const open = useSpace(app);
  return (
    open && (
      <AppLocale app={app}>
        <Items app={app} {...open} />
      </AppLocale>
    )
  );
}

interface ItemsProps extends ShortcutOverlayProps {
  space: Space;
  runner: ShortcutRunner;
}

function Items({ app, space, runner }: ItemsProps) {
  const isOpen = useValue(runner.isPanelOpen);
  const now = useNow(app.ports.client.clock);
  // Only to draw again when something arrives.
  useValue(space.entries);
  if (!isOpen) return null;
  return (
    <QuickPanel
      entries={runner.pasteable}
      now={now}
      onPick={(id) => void runner.paste(id)}
      onClose={runner.closePanel}
    />
  );
}
