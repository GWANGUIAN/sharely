import { GetApp, InstallGuide, type InstallGuideProps, LocaleProvider } from "@sharely/features";
import type { Locale } from "@sharely/i18n";
import { DotBackground, useToast } from "@sharely/ui";
import type { ReactNode } from "react";
import preview from "../../.storybook/preview.tsx";
import { demoText, localeOf } from "./demo-text.ts";

const meta = preview.meta({ title: "Flows/Web visit" });

function Visit({ locale, children }: { locale: Locale; children: ReactNode }) {
  return (
    <LocaleProvider locale={locale}>
      <DotBackground className="min-h-dvh">{children}</DotBackground>
    </LocaleProvider>
  );
}

function Demo({ locale, page }: { locale: Locale; page: (announce: () => void) => ReactNode }) {
  const showToast = useToast();
  return <Visit locale={locale}>{page(() => showToast({ title: demoText(locale).opened }))}</Visit>;
}

export const Desktop = meta.story({
  render: (_, { globals }) => (
    <Demo locale={localeOf(globals)} page={(announce) => <GetApp onDownload={announce} />} />
  ),
});

const install = (props: Pick<InstallGuideProps, "browser" | "isInvited">) =>
  meta.story({
    render: (_, { globals }) => (
      <Demo
        locale={localeOf(globals)}
        page={(announce) => <InstallGuide {...props} onCopyAddress={announce} />}
      />
    ),
  });

export const Iphone = install({ browser: "page-menu", isInvited: false });
export const IphoneFromQr = install({ browser: "page-menu", isInvited: true });
export const IphoneWith26 = install({ browser: "more-button", isInvited: false });
export const IphoneBefore26 = install({ browser: "share-button", isInvited: false });
export const IphoneOtherBrowser = install({ browser: "not-safari", isInvited: false });
