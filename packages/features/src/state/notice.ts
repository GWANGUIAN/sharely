import type { Translate } from "@sharely/i18n";

/** Something to tell the person that no screen is waiting for. Shown as a toast. */
export interface Notice {
  tone?: "success" | "danger";
  /** Takes the language of the moment when it is shown. */
  say: (text: Translate) => string;
  action?: {
    say: (text: Translate) => string;
    hint: (text: Translate) => string;
    run: () => void;
  };
  /** It is gone, after the action too. */
  onClose?: () => void;
}

export type Notify = (notice: Notice) => void;
