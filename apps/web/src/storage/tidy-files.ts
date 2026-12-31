import type { AppCore } from "@sharely/features";
import type { WebFiles } from "./files.ts";

/**
 * Deletes the files of items that are gone. Nobody could open them any more, and the person has no
 * folder to look into. `atStart` are those that were there before the app opened: a file that is just
 * being created belongs to no item for a moment, and must stay.
 */
export function tidyFiles(
  files: Pick<WebFiles, "delete">,
  app: Pick<AppCore, "phase">,
  atStart: readonly string[],
): void {
  let known = new Set(atStart);
  let stop: () => void = () => undefined;
  const keep = (used: ReadonlySet<string>) => {
    const unused = [...known].filter((ref) => !used.has(ref));
    known = new Set(used);
    if (unused.length > 0) void files.delete(unused);
  };
  const follow = () => {
    stop();
    stop = () => undefined;
    const phase = app.phase.get();
    if (phase.step === "start") keep(new Set());
    if (phase.step !== "home") return;
    const { fileRefs } = phase.space;
    keep(fileRefs.get());
    stop = fileRefs.subscribe(() => keep(fileRefs.get()));
  };
  app.phase.subscribe(follow);
  follow();
}
