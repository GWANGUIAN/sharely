import { createObservable } from "@sharely/client";
import type { AppPhase } from "@sharely/features";
import { expect, test } from "vitest";
import { tidyFiles } from "../src/storage/tidy-files.ts";

const START = { step: "start" } as AppPhase;

function open(atStart: string[], used: string[]) {
  const fileRefs = createObservable<ReadonlySet<string>>(new Set(used));
  // Only the part of the space that is looked at.
  const home = { step: "home", space: { fileRefs } } as unknown as AppPhase;
  const phase = createObservable<AppPhase>({ step: "loading" });
  const deleted: string[] = [];
  tidyFiles({ delete: async (refs) => void deleted.push(...refs) }, { phase }, atStart);
  return { phase, home, fileRefs, deleted };
}

test("deletes what no item uses, but never a file that has just been started", () => {
  const { phase, home, fileRefs, deleted } = open(["left over", "used"], ["used"]);
  expect(deleted).toEqual([]);
  phase.set(home);
  expect(deleted).toEqual(["left over"]);
  fileRefs.set(new Set(["used", "new"]));
  expect(deleted).toEqual(["left over"]);
  fileRefs.set(new Set(["new"]));
  expect(deleted).toEqual(["left over", "used"]);
});

test("deletes everything once the device has left the space", () => {
  const { phase, home, deleted } = open([], ["a", "b"]);
  phase.set(home);
  phase.set(START);
  expect(deleted).toEqual(["a", "b"]);
});

test("keeps everything while the saved items cannot be read", () => {
  const { phase, deleted } = open(["a"], []);
  phase.set({ step: "unavailable", isFull: false });
  phase.set({ step: "damaged" });
  expect(deleted).toEqual([]);
});
