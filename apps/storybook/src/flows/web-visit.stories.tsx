import { GetApp, InstallGuide, LocaleProvider } from "@sharely/features";
import { DotBackground, useToast } from "@sharely/ui";
import type { ReactNode } from "react";
import preview from "../../.storybook/preview.tsx";
import { demoText, localeOf } from "./demo-text.ts";

const meta = preview.meta({ title: "Flows/Web visit" });

function Visit({ locale, children }: { locale: "ko" | "en"; children: ReactNode }) {
  return (
    <LocaleProvider locale={locale}>
      <DotBackground className="min-h-dvh">{children}</DotBackground>
    </LocaleProvider>
  );
}

function DemoGetApp({ system, notice }: { system: "android" | "desktop"; notice: string }) {
  const showToast = useToast();
  const announce = () => showToast({ title: notice });
  return <GetApp system={system} onDownload={announce} onOpenApp={announce} />;
}

export const Android = meta.story({
  render: (_, { globals }) => (
    <Visit locale={localeOf(globals)}>
      <DemoGetApp system="android" notice={demoText(localeOf(globals)).opened} />
    </Visit>
  ),
});

export const Desktop = meta.story({
  render: (_, { globals }) => (
    <Visit locale={localeOf(globals)}>
      <DemoGetApp system="desktop" notice={demoText(localeOf(globals)).opened} />
    </Visit>
  ),
});

export const Iphone = meta.story({
  render: (_, { globals }) => (
    <Visit locale={localeOf(globals)}>
      <InstallGuide />
    </Visit>
  ),
});
