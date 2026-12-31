import { DotBackground, ToastProvider } from "@sharely/ui";
import { lazy, type ReactNode, Suspense, useMemo } from "react";
import { useValue } from "../hooks.ts";
import { useText } from "../locale.tsx";
import type { AppCore } from "../state/app.ts";
import { UpdateBanner } from "../update/update-banner.tsx";
import { AppLocale } from "./app-locale.tsx";
import type { AppContext, AppSlots } from "./context.ts";
import { Notices } from "./notices.tsx";
import { Damaged, Loading, Unavailable } from "./problem-screens.tsx";
import { ScreenScrollArea } from "./scroll-area.tsx";

export interface SharelyAppProps {
  /** From `openApp`. */
  app: AppCore;
  slots?: AppSlots;
}

const NO_SLOTS: AppSlots = {};

// Nobody needs both at once: the first start has no items, and later ones have nothing to connect.
const Home = lazy(async () => ({ default: (await import("../home/home.tsx")).Home }));
const StartFlow = lazy(async () => ({ default: (await import("./start-flow.tsx")).StartFlow }));

/** The whole app: everything between the ports and the edge of the window. */
export function SharelyApp({ app, slots = NO_SLOTS }: SharelyAppProps) {
  const context = useMemo<AppContext>(() => ({ ...app, slots }), [app, slots]);
  return (
    <AppLocale app={app}>
      <Toasts>
        <Notices app={app} />
        {slots.titleBar ? (
          <DotBackground className="flex h-dvh flex-col">
            {slots.titleBar}
            <ScreenScrollArea>
              <LoadedScreen app={context} />
            </ScreenScrollArea>
          </DotBackground>
        ) : (
          <DotBackground className="flex min-h-dvh flex-col pt-[env(safe-area-inset-top)]">
            <LoadedScreen app={context} />
          </DotBackground>
        )}
      </Toasts>
    </AppLocale>
  );
}

function Toasts({ children }: { children: ReactNode }) {
  const text = useText();
  return (
    <ToastProvider label={text("common.notification")} closeLabel={text("common.close")}>
      {children}
    </ToastProvider>
  );
}

function LoadedScreen({ app }: { app: AppContext }) {
  return (
    <Suspense fallback={<Loading />}>
      <Screen app={app} />
    </Suspense>
  );
}

function Screen({ app }: { app: AppContext }) {
  const phase = useValue(app.phase);
  switch (phase.step) {
    case "loading":
      return <Loading />;
    case "start":
      return (
        <main className="flex flex-1 flex-col">
          <div className="mx-auto w-full max-w-100 px-5 pt-4 empty:hidden">
            <UpdateBanner app={app} />
          </div>
          <StartFlow start={phase.start} viewfinder={app.slots.viewfinder} />
        </main>
      );
    case "home":
      return <Home app={app} space={phase.space} key={phase.space.id} />;
    case "damaged":
      return <Damaged app={app} />;
    case "unavailable":
      return <Unavailable app={app} isFull={phase.isFull} />;
  }
}
