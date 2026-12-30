import { useMemo } from "react";
import type { Space } from "../state/space.ts";
import type { EntryActions } from "../timeline/entry-row.tsx";

/** Stable, so that a row only renders again when its own item changes. */
export function useEntryActions(space: Space): EntryActions {
  return useMemo(
    () => ({
      onUse: (entry) => void space.use(entry),
      onOpenLink: (entry) => void space.openLink(entry),
      onPin: (id, isPinned) => void space.pin(id, isPinned),
      onDelete: (entry) => space.removing.remove(entry),
      onPause: space.pause,
      onResume: space.resume,
      onDownload: (id) => void space.download(id),
      onRetry: (id) => void space.sending.retry(id),
      onChooseFile: (id) => void space.sending.chooseFile(id),
    }),
    [space],
  );
}
