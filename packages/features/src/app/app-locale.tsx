import { type ReactNode, useEffect } from "react";
import { useValue } from "../hooks.ts";
import { LocaleProvider } from "../locale.tsx";
import type { AppCore } from "../state/app.ts";

/** The language that the person chose. */
export function AppLocale({ app, children }: { app: AppCore; children: ReactNode }) {
  const locale = useValue(app.locale);
  // Screen readers and the choice of fonts depend on it.
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  return <LocaleProvider locale={locale}>{children}</LocaleProvider>;
}
