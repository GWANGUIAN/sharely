import { type Locale, type Translate, translator } from "@sharely/i18n";
import { createContext, type ReactNode, useContext, useMemo } from "react";

const LocaleContext = createContext<Locale>("en");

export function LocaleProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  return <LocaleContext value={locale}>{children}</LocaleContext>;
}

/** Returns a function that looks up product text in the language of the app. */
export function useText(): Translate {
  const locale = useContext(LocaleContext);
  return useMemo(() => translator(locale), [locale]);
}

/** For dates and sizes. */
export const useLocale = () => useContext(LocaleContext);
