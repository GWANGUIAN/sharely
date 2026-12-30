import {
  AddDevice,
  Composer,
  type EntryRowActions,
  JoinedCard,
  JoinedNotice,
  PicturePicker,
  Timeline,
  useText,
} from "@sharely/features";
import { Badge, Button, Dialog, DialogContent, IconButton, Logo, useToast } from "@sharely/ui";
import { Plus, Upload, WifiOff } from "lucide-react";
import { type DragEvent, useEffect, useMemo, useRef, useState } from "react";
import { DemoButton } from "./demo-button.tsx";
import type { demoText } from "./demo-text.ts";
import { isPhone, pictureOf, qrValue } from "./device-kind.ts";
import { useNow, useSecondsUntil, useWorld } from "./use-world.ts";
import { codeOf, type DeviceKind, nameOf, pictureChoices, type WorldStore } from "./world.ts";
import { entriesFor } from "./world-items.ts";

interface HomeProps {
  kind: DeviceKind;
  store: WorldStore;
  demo: ReturnType<typeof demoText>;
  /** The item of the notification that opened the app. */
  openedId: string | null;
}

export function Home({ kind, store, demo, openedId }: HomeProps) {
  const text = useText();
  const world = useWorld(store);
  const { members, newest, joining, offline } = world;
  const alone = members.length === 1;
  const undoSeconds = useSecondsUntil(newest?.undoUntil ?? null);
  const [adding, setAdding] = useState(false);
  const recipients = members
    .filter((member) => member.kind !== kind)
    .map(({ kind: id, name }) => ({ id, name }));
  const everyone = recipients.map(({ id }) => id);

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
  const sendFiles = (files: readonly File[], to: readonly string[]) => {
    for (const { name, size, type } of files) {
      store.send(
        kind,
        { kind: type.startsWith("image/") ? "image" : "file", body: name, size },
        to,
      );
    }
    window.scrollTo(0, 0);
  };

  return (
    <DropZone label={text("compose.drop")} onDrop={(files) => sendFiles(files, everyone)}>
      <main className="mx-auto flex w-full max-w-190 flex-1 flex-col gap-4 px-4 py-4">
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
        {offline && !alone && (
          <div
            role="status"
            className="flex flex-wrap items-center gap-3 rounded-card bg-warning-soft px-4 py-2.5 text-label text-warning-text"
          >
            <p className="min-w-40 flex-1">{text("home.offlineBody")}</p>
            <Button size="sm" onClick={() => store.setOffline(false)}>
              {text("home.checkAgain")}
            </Button>
          </div>
        )}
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
            onSendFirst={() => {
              const body = text("joined.greeting", { device: nameOf(world, kind) });
              store.send(kind, { body }, everyone);
              store.update({ newest: null });
            }}
          />
        )}
        {newest && newest.kind !== kind && (
          <JoinedNotice
            name={nameOf(world, newest.kind)}
            device={pictureOf[newest.kind]}
            undo={undoSeconds > 0 ? { secondsLeft: undoSeconds, onUndo: store.undo } : undefined}
          />
        )}
        {!alone && !newest && <Items {...{ kind, store, demo, openedId }} />}
      </main>
      {!alone && !newest && (
        <BottomBar {...{ kind, store, demo, recipients }} onFiles={sendFiles} />
      )}
      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent title={text("add.title")} closeLabel={text("common.close")}>
          {addDevice}
        </DialogContent>
      </Dialog>
    </DropZone>
  );
}

function Items({ kind, store, demo, openedId }: HomeProps) {
  const text = useText();
  const showToast = useToast();
  const world = useWorld(store);
  const now = useNow();
  const entries = useMemo(() => entriesFor(world, kind), [world, kind]);
  const [copiedId, setCopiedId] = useState(() =>
    openedId !== null && kind === "galaxy" ? openedId : null,
  );
  const fileInput = useRef<HTMLInputElement>(null);
  const replacing = useRef<string | null>(null);

  // Stable, so that rows only render again when their own item changes.
  const actions = useMemo<EntryRowActions>(() => {
    const copy = (id: string) => {
      const entry = entriesFor(store.get(), kind).find((other) => other.id === id);
      if (!entry) return;
      if (entry.kind === "image" || entry.kind === "file") {
        showToast({ title: demo.fileOpened });
        return;
      }
      store.update({ clipboards: { ...store.get().clipboards, [kind]: entry.body } });
      setCopiedId(id);
    };
    const remove = (id: string) => {
      const undo = store.remove(id);
      showToast({
        title: text("item.deleted"),
        action: { label: text("item.undo"), hint: text("item.undoHint"), onPress: undo },
      });
    };

    return {
      onUse: copy,
      onOpenLink: () => showToast({ title: demo.fileOpened }),
      onPin: store.pin,
      onDelete: remove,
      onRemove: remove,
      onPause: (id) => store.setPaused(id, true),
      onResume: (id) => store.setPaused(id, false),
      onRetry: store.retry,
      onDownload: (id) => store.download(id, kind),
      onChooseFile: (id) => {
        replacing.current = id;
        fileInput.current?.click();
      },
    };
  }, [store, kind, demo, showToast, text]);

  return (
    <>
      <input
        ref={fileInput}
        type="file"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file && replacing.current) store.replaceFile(replacing.current, file.name, file.size);
        }}
      />
      <Timeline
        {...{ entries, now, copiedId, actions }}
        highlightedId={openedId}
        emptyAction={
          isPhone(kind) ? null : (
            <Button onClick={() => document.querySelector("textarea")?.focus()}>
              {text("compose.write")}
            </Button>
          )
        }
      />
    </>
  );
}

interface BottomBarProps extends Omit<HomeProps, "openedId"> {
  recipients: readonly { id: DeviceKind; name: string }[];
  onFiles: (files: readonly File[], to: readonly string[]) => void;
}

function BottomBar({ kind, store, demo, recipients, onFiles }: BottomBarProps) {
  const text = useText();
  const showToast = useToast();
  const world = useWorld(store);
  const bar = useRef<HTMLDivElement>(null);
  /** iOS shows its own Paste button first. Holds who the clipboard is for until it is pressed. */
  const [asking, setAsking] = useState<readonly string[] | null>(null);

  useEffect(() => {
    if (!bar.current) return;
    const root = document.documentElement;
    const observer = new ResizeObserver(([entry]) => {
      root.style.setProperty("--toast-lift", `${entry?.borderBoxSize[0]?.blockSize ?? 0}px`);
    });
    observer.observe(bar.current);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--toast-lift");
    };
  }, []);

  const send = (body: string, to: readonly string[]) => {
    store.send(kind, { body }, to);
    window.scrollTo(0, 0);
  };
  const sendClipboard = (to: readonly string[]) => {
    const body = world.clipboards[kind];
    if (body) send(body, to);
    else showToast({ title: text("compose.clipboardEmpty") });
    setAsking(null);
  };
  return (
    <div ref={bar} className="sticky bottom-0 z-20 border-line border-t bg-surface">
      <div className="mx-auto flex max-w-190 flex-col gap-2 px-4 pt-2 pb-4">
        {asking && (
          <DemoButton onClick={() => sendClipboard(asking)}>{demo.systemPaste}</DemoButton>
        )}
        <Composer
          recipients={recipients}
          onSendText={send}
          onSendFiles={onFiles}
          {...(isPhone(kind)
            ? { onSendClipboard: kind === "iphone" ? setAsking : sendClipboard }
            : {})}
        />
      </div>
    </div>
  );
}

interface DropZoneProps {
  label: string;
  onDrop: (files: readonly File[]) => void;
  children: React.ReactNode;
}

function DropZone({ label, onDrop, children }: DropZoneProps) {
  const [over, setOver] = useState(false);
  const accept = (event: DragEvent) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    setOver(true);
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: dropping is an extra way, the file button does the same.
    <div
      className="flex flex-1 flex-col"
      onDragOver={accept}
      onDragLeave={(event) =>
        !event.currentTarget.contains(event.relatedTarget as Node) && setOver(false)
      }
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        onDrop([...event.dataTransfer.files]);
      }}
    >
      {children}
      {over && (
        <div className="pointer-events-none fixed inset-3 z-50 grid place-items-center rounded-dialog border-2 border-accent-text border-dashed bg-scrim">
          <p className="flex items-center gap-3 rounded-card bg-raised px-6 py-4 font-semibold text-heading">
            <Upload aria-hidden="true" />
            {label}
          </p>
        </div>
      )}
    </div>
  );
}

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
      onRetry={() => store.setOffline(false)}
      {...{ code, secondsLeft, offline, replaced: offer.replaced }}
    />
  );
}
