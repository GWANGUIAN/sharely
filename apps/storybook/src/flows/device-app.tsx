import {
  InstallGuide,
  LocaleProvider,
  PicturesToMatch,
  ScanScreen,
  StartScreen,
} from "@sharely/features";
import type { Locale } from "@sharely/i18n";
import { DotBackground, QrCode } from "@sharely/ui";
import { Minus, Square, X } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { DemoButton } from "./demo-button.tsx";
import { demoText } from "./demo-text.ts";
import { isPhone, qrValue } from "./device-kind.ts";
import { Home } from "./home.tsx";
import { LockScreen } from "./lock-screen.tsx";
import type { Scene } from "./scenes.ts";
import { useWorld, useWorldStore } from "./use-world.ts";
import { codeOf, type DeviceKind, picturesOf, type WorldStore } from "./world.ts";

export interface DeviceAppProps {
  kind: DeviceKind;
  locale: Locale;
  /** Already in the space when the device is opened alone. */
  firstDevice?: DeviceKind;
  scene?: Scene;
}

/** One whole device. */
export function DeviceApp({ kind, locale: startLocale, firstDevice, scene }: DeviceAppProps) {
  const [chosen, setChosen] = useState<Locale | null>(null);
  const locale = chosen ?? startLocale;
  const store = useWorldStore({ locale, scene, firstDevice });
  return (
    <LocaleProvider locale={locale}>
      <DotBackground className="flex min-h-dvh flex-col">
        {!isPhone(kind) && <WindowBar />}
        <Screens {...{ kind, locale, store }} onLocaleChange={setChosen} />
      </DotBackground>
    </LocaleProvider>
  );
}

/** S05 decides how the real title bar works. */
function WindowBar() {
  return (
    <div
      aria-hidden="true"
      className="flex h-10 items-center justify-end gap-5 border-line border-b bg-surface px-4 text-muted *:size-4"
    >
      <Minus />
      <Square />
      <X />
    </div>
  );
}

interface ScreenProps {
  kind: DeviceKind;
  store: WorldStore;
}

function Screens({
  kind,
  store,
  locale,
  onLocaleChange,
}: ScreenProps & { locale: Locale; onLocaleChange: (locale: Locale) => void }) {
  const world = useWorld(store);
  const demo = demoText(locale);
  const [installed, setInstalled] = useState(kind !== "iphone");
  const [step, setStep] = useState<"start" | "code" | "scan">("start");
  const [openedId, setOpenedId] = useState<string | null>(null);
  const isMember = world.members.some((member) => member.kind === kind);

  // After a connection ends, the next one begins at the start again.
  useEffect(() => {
    if (isMember) setStep("start");
  }, [isMember]);

  if (!installed) {
    return (
      <>
        <InstallGuide />
        <div className="flex justify-center pb-8">
          <DemoButton onClick={() => setInstalled(true)}>{demo.install}</DemoButton>
        </div>
      </>
    );
  }
  if (isMember && isPhone(kind) && world.locked) {
    return (
      <LockScreen
        {...{ kind, world, demo }}
        onOpen={(id) => {
          setOpenedId(id);
          store.update({ locked: false, notices: [] });
        }}
      />
    );
  }
  if (isMember) return <Home {...{ kind, store, demo, openedId, onLocaleChange }} />;
  if (world.joining === kind) {
    return <PicturesToMatch set={picturesOf(world)} onCancel={store.stopJoining} />;
  }
  if (step === "scan") {
    const state = world.offline ? "offline" : world.cameraDenied ? "denied" : "ready";
    const viewfinder: ReactNode =
      world.members.length > 0 ? (
        <div className="flex flex-col items-center gap-4">
          <QrCode value={qrValue(codeOf(world))} label={demo.scan} className="w-32! rotate-3" />
          <DemoButton onClick={() => store.scan(kind)}>{demo.scan}</DemoButton>
        </div>
      ) : (
        <p className="px-6 text-center text-coral-text text-label">{demo.noQr}</p>
      );
    return (
      <ScanScreen
        {...{ state, viewfinder }}
        onBack={() => setStep("start")}
        onUseCode={() => setStep("code")}
        onRetry={() => store.setOffline(false)}
      />
    );
  }
  return (
    <StartScreen
      key={step}
      {...(isPhone(kind) ? { onScan: () => setStep("scan") } : {})}
      onEnter={(entry) => store.enter(kind, entry)}
      notice={world.ended?.kind === kind ? world.ended.reason : undefined}
      focusEntry={step === "code"}
    />
  );
}
