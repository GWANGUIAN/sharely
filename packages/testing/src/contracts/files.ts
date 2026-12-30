import type { FilePort } from "@sharely/platform";
import { describe, expect, it } from "vitest";
import { unwrap } from "../virtual-device.ts";

export interface FileHarness {
  /** Opens the same files each time, as if the app had restarted. */
  open(): Promise<FilePort>;
  /** Deletes the unfinished or finished file behind `ref`, as another program would. */
  lose(ref: string): Promise<void>;
}

const PART = 70_000;
const wanted = { name: "report.bin", mime: "application/octet-stream", size: 2 * PART + 5 };
const content = Uint8Array.from({ length: wanted.size }, (_, index) => (index * 7) % 251);
const partOf = (index: number) => content.slice(index * PART, (index + 1) * PART);

export function filesContract(name: string, createFiles: () => Promise<FileHarness>) {
  describe(`files contract: ${name}`, () => {
    it("writes parts in any order and reads the finished file in parts", async () => {
      const files = await (await createFiles()).open();
      const sink = unwrap(await files.create(wanted));
      for (const index of [2, 0, 1]) unwrap(await sink.write(index * PART, partOf(index)));
      unwrap(await sink.finish());
      const file = unwrap(await files.open(sink.ref));
      expect(file.size).toBe(wanted.size);
      expect(unwrap(await file.read(PART - 1, PART))).toEqual(
        content.slice(PART - 1, 2 * PART - 1),
      );
      expect(unwrap(await file.read(2 * PART, PART))).toEqual(partOf(2));
    });

    it("continues an unfinished file after a restart", async () => {
      const harness = await createFiles();
      const { ref, write } = unwrap(await (await harness.open()).create(wanted));
      unwrap(await write(2 * PART, partOf(2)));
      unwrap(await write(0, partOf(0)));
      const files = await harness.open();
      const sink = unwrap(await files.resume(ref));
      unwrap(await sink.write(PART, partOf(1)));
      unwrap(await sink.finish());
      const file = unwrap(await files.open(sink.ref));
      expect(unwrap(await file.read(0, wanted.size))).toEqual(content);
    });

    it("never replaces a file of the same name", async () => {
      const files = await (await createFiles()).open();
      const small = { ...wanted, size: 1 };
      const refs: string[] = [];
      for (const value of [1, 2]) {
        const sink = unwrap(await files.create(small));
        unwrap(await sink.write(0, Uint8Array.of(value)));
        unwrap(await sink.finish());
        refs.push(sink.ref);
      }
      const read = async (ref = "") => unwrap(await unwrap(await files.open(ref)).read(0, 1));
      expect(await read(refs[0])).toEqual(Uint8Array.of(1));
      expect(await read(refs[1])).toEqual(Uint8Array.of(2));
    });

    it("does not let a name from another device leave the folder", async () => {
      const files = await (await createFiles()).open();
      const sink = unwrap(await files.create({ ...wanted, name: "../../a:b/..\\c", size: 1 }));
      unwrap(await sink.write(0, Uint8Array.of(1)));
      unwrap(await sink.finish());
      const { name: saved } = unwrap(await files.open(sink.ref));
      expect(saved).not.toMatch(/[\\/:]/);
    });

    it("finishes an empty file", async () => {
      const files = await (await createFiles()).open();
      const sink = unwrap(await files.create({ ...wanted, size: 0 }));
      unwrap(await sink.write(0, new Uint8Array()));
      unwrap(await sink.finish());
      expect(unwrap(await files.open(sink.ref)).size).toBe(0);
    });

    it("says when a file is missing", async () => {
      const harness = await createFiles();
      const files = await harness.open();
      const discarded = unwrap(await files.create(wanted));
      await discarded.discard();
      const lost = unwrap(await files.create(wanted));
      await harness.lose(lost.ref);
      const finished = unwrap(await files.create({ ...wanted, size: 0 }));
      unwrap(await finished.finish());
      const missing = { ok: false, error: "missing" };
      expect(await files.resume(discarded.ref)).toEqual(missing);
      expect(await files.resume(lost.ref)).toEqual(missing);
      expect(await files.resume(finished.ref)).toEqual(missing);
      expect(await files.open("no such file")).toEqual(missing);
    });
  });
}
