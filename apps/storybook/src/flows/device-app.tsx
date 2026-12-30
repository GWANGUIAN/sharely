import {
  AddDevice,
  InstallGuide,
  JoinedCard,
  JoinedNotice,
  LocaleProvider,
  PicturePicker,
  PicturesToMatch,
  ScanScreen,
  StartScreen,
  useText,
} from "@sharely/features";
import type { Locale } from "@sharely/i18n";
import {
  Avatar,
  type AvatarProps,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DotBackground,
  IconButton,
  ListRow,
  Logo,
  QrCode,
} from "@sharely/ui";
import { Minus, Plus, Square, WifiOff, X } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { DemoButton } from "./demo-button.tsx";
import { demoText } from "./demo-text.ts";
import { useSecondsUntil, useWorld, useWorldStore } from "./use-world.ts";
import {
  codeOf,
  type DeviceKind,
  nameOf,
  pictureChoices,
  picturesOf,
  type WorldStore,
} from "./world.ts";

const pictureOf: Record<DeviceKind, AvatarProps["device"]> = {
  windows: "desktop",
  mac: "laptop",
  galaxy: "phone",
  iphone: "phone",
};
const isPhone = (kind: DeviceKind) => kind === "galaxy" || kind === "iphone";
const qrValue = (code: string) => `https://app.sharely.stream/pair#prototype-${code}`;

export interface DeviceAppProps {
  kind: DeviceKind;
  locale: Locale;
  /** Already in the space when the device is opened alone. */
  firstDevice?: DeviceKind;
}

/** One whole device. */
export function DeviceApp({ kind, locale, firstDevice }: DeviceAppProps) {
  const store = useWorldStore(firstDevice);
  return (
    <LocaleProvider locale={locale}>
      <DotBackground className="flex min-h-dvh flex-col">
        {!isPhone(kind) && <WindowBar />}
        <Screens {...{ kind, locale, store }} />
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

function Screens({ kind, store, locale }: ScreenProps & { locale: Locale }) {
  const world = useWorld(store);
  const demo = demoText(locale);
  const [installed, setInstalled] = useState(kind !== "iphone");
  const [step, setStep] = useState<"start" | "code" | "scan">("start");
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
  if (isMember) return <Home {...{ kind, store }} />;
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
        onRetry={() => store.update({ offline: false })}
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

function Home({ kind, store }: ScreenProps) {
  const text = useText();
  const world = useWorld(store);
  const [adding, setAdding] = useState(false);
  const { members, newest, joining, greetings, offline } = world;
  const alone = members.length === 1;
  const undoSeconds = useSecondsUntil(newest?.undoUntil ?? null);

  useEffect(() => {
    if (newest) setAdding(false);
  }, [newest]);

  const addDevice = joining ? (
    <PicturePicker
      device={nameOf(world, joining)}
      choices={pictureChoices}
      onPick={(set) => store.pick(set)}
    />
  ) : (
    <Offer store={store} />
  );

  return (
    <main className="mx-auto flex w-full max-w-170 flex-1 flex-col gap-5 px-5 py-5">
      <div className="flex min-h-11 items-center gap-3">
        <h1>
          <Logo className="h-8" />
        </h1>
        <Badge {...(offline ? { tone: "warning", icon: <WifiOff /> } : {})}>
          {offline ? text("home.offline") : text("home.devices", { count: members.length })}
        </Badge>
        {!alone && (
          <div className="ml-auto">
            {isPhone(kind) ? (
              <IconButton label={text("add.open")} onClick={() => setAdding(true)}>
                <Plus />
              </IconButton>
            ) : (
              <Button size="sm" icon={<Plus />} onClick={() => setAdding(true)}>
                {text("add.open")}
              </Button>
            )}
          </div>
        )}
      </div>
      {alone && (
        <section className="flex flex-col items-center gap-4 py-4">
          {!joining && <h2 className="font-semibold text-title">{text("add.title")}</h2>}
          {addDevice}
        </section>
      )}
      {newest?.kind === kind && (
        <JoinedCard
          name={nameOf(world, kind)}
          device={pictureOf[kind]}
          onRename={(name) => store.rename(kind, name)}
          onSendFirst={() => store.greet(kind)}
        />
      )}
      {newest && newest.kind !== kind && (
        <JoinedNotice
          name={nameOf(world, newest.kind)}
          device={pictureOf[newest.kind]}
          undo={undoSeconds > 0 ? { secondsLeft: undoSeconds, onUndo: store.undo } : undefined}
        />
      )}
      {greetings.length > 0 && (
        <ul>
          {greetings.map(({ id, from }) => (
            <li key={id}>
              <ListRow
                leading={<Avatar device={pictureOf[kindNamed(members, from)]} />}
                title={text("joined.greeting", { device: from })}
                description={text("home.from", { device: from })}
              />
            </li>
          ))}
        </ul>
      )}
      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent title={text("add.title")} closeLabel={text("common.close")}>
          {addDevice}
        </DialogContent>
      </Dialog>
    </main>
  );
}

const kindNamed = (members: readonly { kind: DeviceKind; name: string }[], name: string) =>
  members.find((member) => member.name === name)?.kind ?? "windows";

/** Keeps a fresh code on the screen for as long as it is open. */
function Offer({ store }: { store: WorldStore }) {
  const world = useWorld(store);
  const { offer, offline } = world;
  const secondsLeft = useSecondsUntil(offer.expiresAt);
  useEffect(() => {
    if (offer.expiresAt <= Date.now() || secondsLeft === 0) store.renew();
  }, [offer.expiresAt, secondsLeft, store]);
  const code = codeOf(world);
  return (
    <AddDevice
      qrValue={qrValue(code)}
      onRetry={() => store.update({ offline: false })}
      {...{ code, secondsLeft, offline, replaced: offer.replaced }}
    />
  );
}
