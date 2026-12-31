import type { ReactNode } from "react";
import type { AppCore } from "../state/app.ts";

/** Places where an app adds what only its platform has. */
export interface AppSlots {
  /**
   * Above everything, for a window without a frame of the system. Set `--title-bar` on the root to
   * its height, so that dialogs leave it free.
   */
  titleBar?: ReactNode;
  /** The live picture of the camera. */
  viewfinder?: ReactNode;
  /** Whether notifications really arrive, next to their settings. */
  notificationStatus?: ReactNode;
  /** At the end of the settings. */
  settings?: ReactNode;
}

export type AppContext = AppCore & { slots: AppSlots };
