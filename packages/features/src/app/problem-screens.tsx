import { Button, EmptyState, Logo, Skeleton } from "@sharely/ui";
import { DatabaseZap, HardDrive } from "lucide-react";
import { useState } from "react";
import { useText } from "../locale.tsx";
import type { AppCore } from "../state/app.ts";

/** While the saved items are read. Looks like the home screen, so that little moves. */
export function Loading() {
  const text = useText();
  return (
    <main className="mx-auto flex w-full max-w-190 flex-1 flex-col gap-4 px-4 py-4">
      <div className="flex min-h-11 items-center">
        <Logo className="h-8" />
      </div>
      <p role="status" className="sr-only">
        {text("app.loading")}
      </p>
      {["w-2/3", "w-1/2", "w-3/5"].map((width) => (
        <div key={width} className="flex min-h-16 items-center gap-3.5 px-3.5">
          <Skeleton className="size-10 rounded-button" />
          <Skeleton className={width} />
        </div>
      ))}
    </main>
  );
}

export function Damaged({ app }: { app: AppCore }) {
  const text = useText();
  const { isBusy, run } = useBusy(app.startOver);
  return (
    <main className="m-auto px-5">
      <EmptyState
        image={<DatabaseZap />}
        title={text("app.damagedTitle")}
        description={text("app.damagedBody")}
        action={
          <Button variant="primary" loading={isBusy} onClick={run}>
            {text("home.connectAgain")}
          </Button>
        }
      />
    </main>
  );
}

export function Unavailable({ app, isFull }: { app: AppCore; isFull: boolean }) {
  const text = useText();
  const { isBusy, run } = useBusy(app.retry);
  return (
    <main className="m-auto px-5">
      <EmptyState
        image={<HardDrive />}
        title={text(isFull ? "app.fullTitle" : "app.unavailableTitle")}
        description={text(isFull ? "app.fullBody" : "app.unavailableBody")}
        action={
          <Button variant="primary" loading={isBusy} onClick={run}>
            {text("app.retry")}
          </Button>
        }
      />
    </main>
  );
}

function useBusy(work: () => Promise<void>) {
  const [isBusy, setIsBusy] = useState(false);
  const run = async () => {
    setIsBusy(true);
    await work();
    setIsBusy(false);
  };
  return { isBusy, run: () => void run() };
}
