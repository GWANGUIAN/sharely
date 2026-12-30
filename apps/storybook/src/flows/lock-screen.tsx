import { useText } from "@sharely/features";
import { Card, LogoMark } from "@sharely/ui";
import { DemoButton } from "./demo-button.tsx";
import type { demoText } from "./demo-text.ts";
import type { DeviceKind, World } from "./world.ts";
import { entriesFor } from "./world-items.ts";

interface LockScreenProps {
  kind: DeviceKind;
  world: World;
  demo: ReturnType<typeof demoText>;
  onOpen: (id: string | null) => void;
}

/** Drawn by the system in reality. The content stays hidden, as on a new installation. */
export function LockScreen({ kind, world, demo, onOpen }: LockScreenProps) {
  const text = useText();
  const entries = entriesFor(world, kind).filter(
    ({ id, mine }) => !mine && world.notices.includes(id),
  );
  return (
    <main className="flex flex-1 flex-col gap-3 px-4 py-10">
      <h1 className="mb-6 text-center font-semibold text-display">9:41</h1>
      {entries.length === 0 && (
        <p className="text-center text-coral-text text-label">{demo.lockEmpty}</p>
      )}
      {entries.map(({ id, from }) => (
        <Card key={id} asChild interactive>
          <button type="button" onClick={() => onOpen(id)}>
            <span className="flex items-center gap-3">
              <LogoMark className="size-8 shrink-0" />
              <span>
                <span className="block font-semibold text-body">
                  {text("notice.text", { device: from })}
                </span>
                <span className="block text-label text-muted">{text("notice.tapToCopy")}</span>
              </span>
            </span>
          </button>
        </Card>
      ))}
      <div className="mt-auto flex justify-center">
        <DemoButton onClick={() => onOpen(null)}>{demo.unlock}</DemoButton>
      </div>
    </main>
  );
}
