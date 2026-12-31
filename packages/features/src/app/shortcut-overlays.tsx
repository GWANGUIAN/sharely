import { type ReactNode, useEffect } from "react";
import { LocaleProvider } from "../locale.tsx";
import { PastePreview } from "../shortcuts/paste-preview.tsx";
import { QuickPanel } from "../shortcuts/quick-panel.tsx";
import { ShareHud } from "../shortcuts/share-hud.tsx";
import type { OverlayAction, OverlayState } from "../state/overlays.ts";

export interface ShortcutOverlayProps {
  /** From `watchOverlays`, also when that runs in another window. */
  state: OverlayState;
  onAction: (action: OverlayAction) => void;
}

/** The answer to a shortcut. Goes away by itself, but not under the pointer or the focus. */
export function ShortcutHud({ state, onAction }: ShortcutOverlayProps) {
  const { hud, locale, keyboard } = state;
  if (!hud) return null;
  const hold = () => onAction({ type: "hold" });
  const release = () => onAction({ type: "release" });
  return (
    <OverlayLocale locale={locale}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: only keeps the message on the screen. */}
      <div key={hud.id} onMouseEnter={hold} onMouseLeave={release} onFocus={hold} onBlur={release}>
        <ShareHud
          message={hud.message}
          keyboard={keyboard}
          onSendOnce={() => onAction({ type: "send-once" })}
          onYield={(app) => onAction({ type: "yield", app })}
          onRequestAccess={() => onAction({ type: "request-access" })}
          onOpenClipboardSettings={() => onAction({ type: "open-clipboard-settings" })}
        />
      </div>
    </OverlayLocale>
  );
}

/** The window for earlier items. */
export function ShortcutItems({ state, onAction }: ShortcutOverlayProps) {
  const { panel, locale } = state;
  if (!panel) return null;
  return (
    <OverlayLocale locale={locale}>
      <QuickPanel
        key={panel.openedAt}
        entries={panel.entries}
        now={panel.openedAt}
        onPick={(id) => onAction({ type: "pick", id })}
        onClose={() => onAction({ type: "close-panel" })}
      />
    </OverlayLocale>
  );
}

/** What the paste shortcut pastes once it is released. There is nothing to press in it. */
export function ShortcutPreview({ state }: Pick<ShortcutOverlayProps, "state">) {
  const { preview, locale } = state;
  if (!preview) return null;
  const { openedAt, ...shown } = preview;
  return (
    <OverlayLocale locale={locale}>
      <PastePreview {...shown} now={openedAt} />
    </OverlayLocale>
  );
}

function OverlayLocale({
  locale,
  children,
}: {
  locale: OverlayState["locale"];
  children: ReactNode;
}) {
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  return <LocaleProvider locale={locale}>{children}</LocaleProvider>;
}
