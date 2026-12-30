import { err, ok, type Result, safeFileName } from "@sharely/core";
import type { ClipboardSnapshot } from "../clipboard.ts";
import { createEmitter } from "../emitter.ts";
import type {
  FileError,
  FilePort,
  FileSink,
  FileSource,
  HotkeyPort,
  ScanError,
  ScannerPort,
  SelectionError,
  SelectionPort,
  SharedIntake,
  ShareIntakePort,
} from "../input.ts";

export interface FakeHotkeys extends HotkeyPort {
  press(accelerator: string): void;
}

/** `taken` lists the shortcuts that another app holds. */
export function createFakeHotkeys(taken: readonly string[] = []): FakeHotkeys {
  const handlers = new Map<string, () => void>();
  return {
    async register(accelerator, onPress) {
      if (taken.includes(accelerator) || handlers.has(accelerator)) return err("taken");
      handlers.set(accelerator, onPress);
      return ok(() => {
        handlers.delete(accelerator);
      });
    },
    press: (accelerator) => handlers.get(accelerator)?.(),
  };
}

export interface FakeSelection extends SelectionPort {
  select(result: Result<ClipboardSnapshot, SelectionError>): void;
}

export function createFakeSelection(): FakeSelection {
  let current: Result<ClipboardSnapshot, SelectionError> = err("empty");
  return {
    read: async () => current,
    select(result) {
      current = result;
    },
  };
}

export interface FakeShareIntake extends ShareIntakePort {
  share(intake: SharedIntake): void;
}

export function createFakeShareIntake(): FakeShareIntake {
  const shares = createEmitter<SharedIntake>();
  return { onShare: shares.subscribe, share: shares.emit };
}

export function createFakeScanner(result: Result<string, ScanError>): ScannerPort {
  return { scan: async () => result };
}

export interface FakeFile extends FileSource {
  /** Saves other content over it. */
  change(bytes: Uint8Array<ArrayBuffer>): void;
}

export function createFakeFile(
  name: string,
  mime: string,
  bytes: Uint8Array<ArrayBuffer>,
  ref: string | null = name,
): FakeFile {
  let content = bytes;
  let modifiedAt = 1;
  return {
    name,
    mime,
    ref,
    get size() {
      return content.length;
    },
    get modifiedAt() {
      return modifiedAt;
    },
    read: async (offset, length) => ok(content.slice(offset, offset + length)),
    change(changed) {
      content = changed;
      modifiedAt += 1;
    },
  };
}

export interface FakeFiles extends FilePort {
  /** Finished files by name. */
  readonly saved: ReadonlyMap<string, Uint8Array<ArrayBuffer>>;
  /** Unfinished files by `ref`. */
  readonly partial: ReadonlyMap<string, Uint8Array<ArrayBuffer>>;
  /** Lets `open` find a file. */
  add(file: FileSource): void;
  /** Deletes a file, finished or not. */
  lose(ref: string): void;
}

/** Outlives a restart of the app under test: pass the same one to the next. */
export function createFakeFiles(
  toPick: readonly FileSource[] = [],
  freeBytes = Number.POSITIVE_INFINITY,
): FakeFiles {
  const saved = new Map<string, Uint8Array<ArrayBuffer>>();
  const partial = new Map<string, Uint8Array<ArrayBuffer>>();
  const files = new Map<string, FileSource>();
  const names = new Map<string, { name: string; mime: string }>();
  const add = (file: FileSource) => {
    if (file.ref !== null) files.set(file.ref, file);
  };
  for (const file of toPick) add(file);

  const sinkOf = (ref: string): FileSink => ({
    ref,
    async write(offset, part) {
      const bytes = partial.get(ref);
      if (!bytes) return err<FileError>("missing");
      if (offset + part.length > bytes.length) return err<FileError>("full");
      bytes.set(part, offset);
      return ok(undefined);
    },
    async finish() {
      const bytes = partial.get(ref);
      const { name = "", mime = "" } = names.get(ref) ?? {};
      if (!bytes) return err<FileError>("missing");
      partial.delete(ref);
      saved.set(name, bytes);
      add(createFakeFile(name, mime, bytes, ref));
      return ok(undefined);
    },
    async discard() {
      partial.delete(ref);
    },
  });

  return {
    saved,
    partial,
    add,
    lose(ref) {
      files.delete(ref);
      partial.delete(ref);
    },
    pick: async () => toPick,
    async open(ref) {
      const file = files.get(ref);
      return file ? ok(file) : err<FileError>("missing");
    },
    async create({ name, mime, size }) {
      if (size > freeBytes) return err<FileError>("full");
      const ref = `sink-${names.size + 1}`;
      names.set(ref, { name: safeFileName(name), mime });
      partial.set(ref, new Uint8Array(size));
      return ok(sinkOf(ref));
    },
    resume: async (ref) => (partial.has(ref) ? ok(sinkOf(ref)) : err<FileError>("missing")),
  };
}
