import { Skeleton } from "@sharely/ui";
import { lazy, Suspense } from "react";
import type { AppContext } from "../app/context.ts";
import type { Space } from "../state/space.ts";

const load = () => import("./settings-panel.tsx");
const Panel = lazy(async () => ({ default: (await load()).SettingsPanel }));

/** Fetches the settings before anyone opens them. The app starts without waiting for that. */
export const preloadSettings = () => void load();

export function LazySettings(props: { app: AppContext; space: Space }) {
  return (
    <Suspense fallback={<Skeleton className="h-40 w-full" />}>
      <Panel {...props} />
    </Suspense>
  );
}
