import type { AppCore } from "@sharely/features";
import { type MessageKey, translator } from "@sharely/i18n";
import { type Native, oneOf, run, system } from "./native/native.ts";

const ignored = oneOf(["unavailable"], "unavailable");

/** The same names as `MenuLabels` in `system/macos/menu.rs`. */
const LABELS = {
  about: "menu.about",
  hide: "menu.hide",
  hideOthers: "menu.hideOthers",
  showAll: "menu.showAll",
  quit: "menu.quit",
  edit: "menu.edit",
  undo: "menu.undo",
  redo: "menu.redo",
  cut: "menu.cut",
  copy: "menu.copy",
  paste: "menu.paste",
  selectAll: "menu.selectAll",
  window: "menu.window",
  minimize: "menu.minimize",
  zoom: "menu.zoom",
  fullScreen: "menu.fullScreen",
  close: "menu.close",
} as const satisfies Record<string, MessageKey>;

/** Keeps the menu at the top of the screen in the language of the app. */
export function followMenu(native: Native, app: AppCore) {
  const update = () => {
    const text = translator(app.locale.get());
    const labels = Object.fromEntries(
      Object.entries(LABELS).map(([name, key]) => [name, text(key)]),
    );
    void run(native, system({ do: "menu", labels }), ignored);
  };
  app.locale.subscribe(update);
  update();
}
