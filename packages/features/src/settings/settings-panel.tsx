import type { ClientSettings } from "@sharely/client";
import { Button, Select, Switch } from "@sharely/ui";
import type { ReactNode } from "react";
import type { AppContext } from "../app/context.ts";
import { useValue } from "../hooks.ts";
import { useLocale, useText } from "../locale.tsx";
import { copyKeys } from "../shortcuts/shortcut.ts";
import type { Preferences } from "../state/preferences.ts";
import type { Space } from "../state/space.ts";
import { formatSize } from "../timeline/format.ts";
import { UpdatePanel } from "../update/update-panel.tsx";
import { IphoneShortcutPanel } from "./iphone-shortcut-panel.tsx";
import { RecoveryPanel } from "./recovery-panel.tsx";
import { ShortcutPanel } from "./shortcut-panel.tsx";

const languages = [
  { value: "ko", label: "한국어" },
  { value: "en", label: "English" },
];

type Toggle = "autoCopy" | "autoShare" | "preview" | "linkTitles" | "pastePreview";

/** What this device cannot do is left out. */
export function SettingsPanel({ app, space }: { app: AppContext; space: Space }) {
  const text = useText();
  const locale = useLocale();
  const preferences = useValue(app.preferences);
  const { capabilities, linkTitles, iphoneShortcutLink } = app.ports;
  const change = (changes: Partial<Preferences>) => void app.changePreferences(changes);
  const keys = copyKeys(app.ports.shortcuts?.keyboard ?? "pc");
  const toggle = (key: Toggle) => (
    <Switch
      label={text(`settings.${key}`)}
      description={
        key === "autoShare" ? text("settings.autoShareBody", { keys }) : text(`settings.${key}Body`)
      }
      checked={preferences[key]}
      onCheckedChange={(isOn) => change({ [key]: isOn })}
    />
  );
  return (
    <div className="flex flex-col gap-8">
      {space.shortcuts && (
        <Section title={text("shortcut.title")}>
          {toggle("pastePreview")}
          <ShortcutPanel runner={space.shortcuts} preferences={preferences} />
        </Section>
      )}
      {(capabilities.autoShareOnCopy || linkTitles) && (
        <Section title={text("settings.sending")}>
          {capabilities.autoShareOnCopy && toggle("autoShare")}
          {linkTitles && toggle("linkTitles")}
        </Section>
      )}
      <Section title={text("settings.receiving")}>
        {capabilities.backgroundClipboardWrite && toggle("autoCopy")}
        <AutoDownload space={space} />
      </Section>
      <Section title={text("settings.notifications")}>
        <NotificationSettings space={space}>
          {/* The service that brings the notification cannot read the content. */}
          {capabilities.push === "web-push" ? (
            <>
              <p className="text-label text-muted">{text("settings.notificationsWithout")}</p>
              {app.slots.notificationStatus}
            </>
          ) : (
            toggle("preview")
          )}
        </NotificationSettings>
      </Section>
      {iphoneShortcutLink && (
        <Section title={text("iphoneShortcut.title")}>
          <IphoneShortcutPanel
            shortcut={space.iphoneShortcut}
            onInstall={() => void app.ports.opener.openLink(iphoneShortcutLink)}
          />
        </Section>
      )}
      <Section title={text("settings.storage")}>
        <Retention space={space} />
      </Section>
      <Section title={text("recovery.title")}>
        <RecoveryPanel recovery={space.recovery} />
      </Section>
      <Select
        label={text("settings.language")}
        options={languages}
        value={locale}
        onValueChange={(value) => change({ locale: value === "en" ? "en" : "ko" })}
      />
      {app.slots.settings}
      {app.updates && app.updates.way !== "on-start" && (
        <Section title={text("update.title")}>
          <UpdatePanel updates={app.updates} />
        </Section>
      )}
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

/** Asks for the permission only when the person wants notifications. */
function NotificationSettings({ space, children }: { space: Space; children: ReactNode }) {
  const text = useText();
  const permission = useValue(space.permission);
  switch (permission) {
    case "granted":
      return children;
    case "denied":
      return <p className="text-label text-muted">{text("settings.permissionDenied")}</p>;
    case "not-asked":
      return (
        <div className="flex flex-col items-start gap-3">
          <p className="text-label text-muted">{text("settings.askPermissionBody")}</p>
          <Button onClick={() => void space.askPermission()}>
            {text("settings.askPermission")}
          </Button>
        </div>
      );
    case null:
      return null;
  }
}

interface AmountSelectProps {
  label: string;
  hint?: string;
  value: number | null;
  /** Null means without a limit. */
  amounts: readonly (number | null)[];
  labelOf: (amount: number | null) => string;
  onChange: (amount: number | null) => void;
}

function AmountSelect({ label, hint, value, amounts, labelOf, onChange }: AmountSelectProps) {
  // An older or newer version may have saved something that is not in the list.
  const all = amounts.includes(value) ? amounts : [value, ...amounts];
  return (
    <Select
      label={label}
      {...(hint ? { hint } : {})}
      options={all.map((amount) => ({ value: String(amount), label: labelOf(amount) }))}
      value={String(value)}
      onValueChange={(chosen) => {
        const amount = all.find((option) => String(option) === chosen);
        if (amount !== undefined) onChange(amount);
      }}
    />
  );
}

const DAY = 86_400_000;
const KEEP: readonly ClientSettings["keepMs"][] = [DAY, 7 * DAY, 30 * DAY, null];

function Retention({ space }: { space: Space }) {
  const text = useText();
  const { keepMs } = useValue(space.settings);
  const labelOf = (amount: number | null) => {
    if (amount === null) return text("settings.keepForever");
    const count = Math.round(amount / DAY);
    return count === 1 ? text("settings.keepDay") : text("settings.keepDays", { count });
  };
  return (
    <AmountSelect
      label={text("settings.keep")}
      hint={text("settings.keepBody")}
      value={keepMs}
      amounts={KEEP}
      labelOf={labelOf}
      onChange={(chosen) => void space.changeSettings({ keepMs: chosen })}
    />
  );
}

const MIB = 1024 * 1024;
/** Larger than any file that Sharely takes. */
const EVERYTHING = 1024 * MIB;
const AUTO_DOWNLOAD = [0, 5 * MIB, 20 * MIB, 100 * MIB, EVERYTHING];

function AutoDownload({ space }: { space: Space }) {
  const text = useText();
  const locale = useLocale();
  const { autoDownloadBytes } = useValue(space.settings);
  const labelOf = (amount: number | null) => {
    if (amount === 0) return text("settings.autoDownloadNone");
    if (amount === null || amount >= EVERYTHING) return text("settings.autoDownloadAll");
    // Sizes are shown in thousands everywhere, so this one is as well.
    const size = formatSize(Math.round(amount / MIB) * 1_000_000, locale);
    return text("settings.autoDownloadUpTo", { size });
  };
  return (
    <AmountSelect
      label={text("settings.autoDownload")}
      value={autoDownloadBytes}
      amounts={AUTO_DOWNLOAD}
      labelOf={labelOf}
      onChange={(chosen) => {
        if (chosen !== null) void space.changeSettings({ autoDownloadBytes: chosen });
      }}
    />
  );
}
