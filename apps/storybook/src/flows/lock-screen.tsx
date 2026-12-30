import { Card, LogoMark } from "@sharely/ui";
import { DemoButton } from "./demo-button.tsx";
import type { demoText } from "./demo-text.ts";
import type { DemoWorld, RunningDevice } from "./demo-world.ts";
import { useValue } from "./use-demo-world.ts";

interface LockScreenProps {
  device: RunningDevice;
  world: DemoWorld;
  demo: ReturnType<typeof demoText>;
}

/** Drawn by the system in reality, from the notifications of the app. */
export function LockScreen({ device, world, demo }: LockScreenProps) {
  const { notifications, lifecycle } = device;
  const visible = useValue(notifications.visible);
  const unlock = () => {
    lifecycle.emit("resumed");
    world.isLocked.set(false);
  };
  return (
    <main className="flex min-h-dvh flex-col gap-3 px-4 py-10">
      <h1 className="mb-6 text-center font-semibold text-display">9:41</h1>
      {visible.length === 0 && (
        <p className="text-center text-coral-text text-label">{demo.lockEmpty}</p>
      )}
      {visible.map(({ id, title, body }) => (
        <Card key={id} asChild interactive>
          <button
            type="button"
            onClick={() => {
              unlock();
              notifications.open(id);
            }}
          >
            <span className="flex items-center gap-3">
              <LogoMark className="size-8 shrink-0" />
              <span>
                <span className="block font-semibold text-body">{title}</span>
                <span className="block text-label text-muted">{body}</span>
              </span>
            </span>
          </button>
        </Card>
      ))}
      <div className="mt-auto flex justify-center">
        <DemoButton onClick={unlock}>{demo.unlock}</DemoButton>
      </div>
    </main>
  );
}
