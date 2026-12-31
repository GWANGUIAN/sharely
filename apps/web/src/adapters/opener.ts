import { err, ok } from "@sharely/core";
import type { OpenerPort } from "@sharely/platform";
import type { WebFiles } from "../storage/files.ts";

/** Files go to the share sheet, where the person saves them or picks an app. */
export function createOpener(files: Pick<WebFiles, "fileOf">): OpenerPort {
  return {
    async openLink(url) {
      const link = document.createElement("a");
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.click();
      return ok(undefined);
    },
    async openFile(ref) {
      const file = await files.fileOf(ref);
      if (!file.ok) return err("missing");
      const data = { files: [file.value] };
      if (!navigator.canShare?.(data)) return err("unavailable");
      try {
        await navigator.share(data);
        return ok(undefined);
      } catch (error) {
        // The person closed the sheet, which is not a failure.
        const isClosed = error instanceof DOMException && error.name === "AbortError";
        return isClosed ? ok(undefined) : err("unavailable");
      }
    },
  };
}
