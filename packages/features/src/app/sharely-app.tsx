import { DotBackground, ToastProvider } from "@sharely/ui";
import { type ReactNode, useMemo } from "react";
import { Home } from "../home/home.tsx";
import { useValue } from "../hooks.ts";
import { useText } from "../locale.tsx";
import type { AppCore } from "../state/app.ts";
import { AppLocale } from "./app-locale.tsx";
import type { AppContext, AppSlots } from "./context.ts";
import { Notices } from "./notices.tsx";
import { Damaged, Loading, Unavailable } from "./problem-screens.tsx";
import { ScreenScrollArea } from "./scroll-area.tsx";
import { StartFlow } from "./start-flow.tsx";

export interface SharelyAppProps {
  /** From `openApp`. */
  app: AppCore;
  slots?: AppSlots;
}

const NO_SLOTS: AppSlots = {};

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
              <Screen app={context} />
            </ScreenScrollArea>
          </DotBackground>
        ) : (
          <DotBackground className="flex min-h-dvh flex-col">
            <Screen app={context} />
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

function Screen({ app }: { app: AppContext }) {
  const phase = useValue(app.phase);
  switch (phase.step) {
    case "loading":
      return <Loading />;
    case "start":
      return (
        <main className="flex flex-1 flex-col">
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
