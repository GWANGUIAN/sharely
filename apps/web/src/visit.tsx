import { GetApp, InstallGuide, LocaleProvider, useText } from "@sharely/features";
import { resolveLocale } from "@sharely/i18n";
import { DotBackground, ToastProvider, useToast } from "@sharely/ui";
import { type ReactNode, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import type { Visitor } from "./visitor.ts";

interface VisitProps {
  visitor: Exclude<Visitor, { kind: "app" }>;
  isInvited: boolean;
}

export function showVisit(root: HTMLElement, props: VisitProps) {
  const locale = resolveLocale(navigator.languages);
  document.documentElement.lang = locale;
  createRoot(root).render(
    <StrictMode>
      <LocaleProvider locale={locale}>
        <Toasts>
          <DotBackground className="min-h-dvh pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
            <Visit {...props} />
          </DotBackground>
        </Toasts>
      </LocaleProvider>
    </StrictMode>,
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

/** What a browser shows. The app itself only runs from the Home Screen. */
function Visit({ visitor, isInvited }: VisitProps) {
  const text = useText();
  const showToast = useToast();
  const copyAddress = async () => {
    const { origin, host } = location;
    const isCopied = await navigator.clipboard?.writeText(origin).then(
      () => true,
      () => false,
    );
    const title = isCopied
      ? text("install.addressCopied")
      : text("install.addressNotCopied", { address: host });
    showToast({ title, tone: isCopied ? "success" : "danger" });
  };
  switch (visitor.kind) {
    case "computer":
      return <GetApp onDownload={(build) => location.assign(`/download/${build}`)} />;
    case "install":
      return (
        <InstallGuide
          browser={visitor.browser}
          isInvited={isInvited}
          onCopyAddress={() => void copyAddress()}
        />
      );
  }
}
