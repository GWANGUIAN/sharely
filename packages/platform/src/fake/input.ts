import { err, ok, type Result } from "@sharely/core";
import type { ClipboardSnapshot } from "../clipboard.ts";
import type {
  FileError,
  FilePort,
  FileSource,
  HotkeyPort,
  ScanError,
  ScannerPort,
  SelectionError,
  SelectionPort,
  SharedIntake,
  ShareIntakePort,
} from "../input.ts";
import { createEmitter } from "./emitter.ts";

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

export function createFakeFile(name: string, mime: string, bytes: Uint8Array): FileSource {
  return {
    name,
    mime,
    size: bytes.length,
    read: async (offset, length) => ok(bytes.slice(offset, offset + length)),
  };
}

export interface FakeFiles extends FilePort {
  /** Finished files by name. */
  readonly saved: ReadonlyMap<string, Uint8Array>;
}

export function createFakeFiles(
  toPick: readonly FileSource[] = [],
  freeBytes = Number.POSITIVE_INFINITY,
): FakeFiles {
  const saved = new Map<string, Uint8Array>();
  return {
    saved,
    pick: async () => toPick,
    async create({ name, size }) {
      if (size > freeBytes) return err<FileError>("full");
      const bytes = new Uint8Array(size);
      return ok({
        async write(offset, part) {
          if (offset + part.length > size) return err<FileError>("full");
          bytes.set(part, offset);
          return ok(undefined);
        },
        async finish() {
          saved.set(name, bytes);
          return ok(undefined);
        },
        async discard() {
          saved.delete(name);
        },
      });
    },
  };
}
