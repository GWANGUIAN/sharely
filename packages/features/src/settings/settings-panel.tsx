import type { Locale } from "@sharely/i18n";
import { Select, Switch } from "@sharely/ui";
import type { ReactNode } from "react";
import { useLocale, useText } from "../locale.tsx";
import { RecoveryCode, type RecoveryCodeProps } from "./recovery-code.tsx";

export interface Preferences {
  autoCopy: boolean;
  autoShare: boolean;
  preview: boolean;
}

export interface SettingsPanelProps {
  preferences: Preferences;
  onChange: (change: Partial<Preferences>) => void;
  onLocaleChange: (locale: Locale) => void;
  recovery: RecoveryCodeProps;
  /** Leave out what this device cannot do. */
  can: { autoCopy: boolean; autoShare: boolean };
  /** `ShortcutSettings` on devices that have global shortcuts. */
  shortcuts?: ReactNode;
}

const languages = [
  { value: "ko", label: "한국어" },
  { value: "en", label: "English" },
];

export function SettingsPanel({
  preferences,
  onChange,
  onLocaleChange,
  recovery,
  can,
  shortcuts,
}: SettingsPanelProps) {
  const text = useText();
  const locale = useLocale();
  const toggle = (key: keyof Preferences) => (
    <Switch
      label={text(`settings.${key}`)}
      description={text(`settings.${key}Body`)}
      checked={preferences[key]}
      onCheckedChange={(on) => onChange({ [key]: on })}
    />
  );
  return (
    <div className="flex flex-col gap-8">
      {shortcuts && (
        <Section title={text("shortcut.title")}>
          {shortcuts}
          {can.autoShare && <div className="mt-4">{toggle("autoShare")}</div>}
        </Section>
      )}
      <Section title={text("settings.receiving")}>
        {can.autoCopy && toggle("autoCopy")}
        {toggle("preview")}
      </Section>
      <Section title={text("recovery.title")}>
        <RecoveryCode {...recovery} />
      </Section>
      <Select
        label={text("settings.language")}
        options={languages}
        value={locale}
        onValueChange={(value) => onLocaleChange(value === "en" ? "en" : "ko")}
      />
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-semibold text-heading">{title}</h2>
      {children}
    </section>
  );
}
