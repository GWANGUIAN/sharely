import type { DeviceView } from "@sharely/client";
import { useEffect } from "react";
import type { AppContext } from "../app/context.ts";
import { devicePictures } from "../app/device-picture.ts";
import { useSecondsUntil, useValue } from "../hooks.ts";
import { useText } from "../locale.tsx";
import { JoinedCard, JoinedNotice } from "../pairing/joined.tsx";
import { AccessCard } from "../shortcuts/access-card.tsx";
import { isSame } from "../shortcuts/shortcut.ts";
import { ShortcutPractice } from "../shortcuts/shortcut-practice.tsx";
import type { ShortcutRunner } from "../state/shortcuts.ts";
import type { NewArrival, Space } from "../state/space.ts";
import { InvitePanel } from "./invite-panel.tsx";

interface WelcomeProps {
  app: AppContext;
  space: Space;
  devices: readonly DeviceView[];
  isAlone: boolean;
  arrival: NewArrival | null;
}

/** The first steps: connect a device, hear that it worked, send something. */
export function Welcome({ app, space, devices, isAlone, arrival }: WelcomeProps) {
  const text = useText();
  const { hasPracticed, hasSeenAccess, shortcuts } = useValue(app.preferences);
  const entries = useValue(space.entries);
  const { step } = useValue(space.inviting.state);
  const self = devices.find(({ isSelf }) => isSelf);

  if (isAlone) {
    // These steps have a heading of their own.
    const hasTitle = step === "comparing" || step === "adding";
    return (
      <section className="flex flex-col items-center gap-4 py-4">
        {!hasTitle && <h2 className="text-center font-semibold text-title">{text("add.title")}</h2>}
        <InvitePanel {...{ app, space }} />
      </section>
    );
  }
  // Not while the connection can still be taken back: that notice comes first.
  if (arrival) return <Arrival {...{ app, space, arrival }} />;
  const greet = () => {
    const greeting = text("joined.greeting", { device: self?.name ?? "" });
    void space.sending.send(greeting, "all");
  };
  return (
    <>
      {space.isWelcome && entries.length === 0 && self && (
        <JoinedCard
          name={self.name}
          device={devicePictures[self.kind]}
          onRename={(name) => void space.rename(name)}
          onSendFirst={space.shortcuts ? undefined : greet}
        />
      )}
      {space.shortcuts && !hasSeenAccess && (
        <AskForAccess
          runner={space.shortcuts}
          onLater={() => void app.changePreferences({ hasSeenAccess: true })}
        />
      )}
      {space.shortcuts && !hasPracticed && (
        <Practice
          runner={space.shortcuts}
          copy={shortcuts.copy}
          onEnd={() => void app.changePreferences({ hasPracticed: true })}
          onSend={(sentence) => void space.sending.send(sentence, "all")}
        />
      )}
    </>
  );
}

function Arrival({
  app,
  space,
  arrival,
}: Pick<WelcomeProps, "app" | "space"> & { arrival: NewArrival }) {
  const { guest, undoUntil } = arrival;
  const secondsLeft = useSecondsUntil(app.ports.client.clock, undoUntil);
  return (
    <JoinedNotice
      name={guest.name}
      device={devicePictures[guest.kind]}
      undo={secondsLeft > 0 ? { secondsLeft, onUndo: space.undoArrival } : undefined}
    />
  );
}

/** Until the permission is there, or the person has put it off. The settings have it as well. */
function AskForAccess({ runner, onLater }: { runner: ShortcutRunner; onLater: () => void }) {
  const access = useValue(runner.access);
  if (!access || access.isGranted) return null;
  const { keyboard } = runner;
  return (
    <AccessCard
      {...{ keyboard, onLater, list: access.list }}
      onRequest={() => void runner.requestAccess()}
    />
  );
}

interface PracticeProps {
  runner: ShortcutRunner;
  copy: Parameters<typeof isSame>[0];
  onSend: (sentence: string) => void;
  onEnd: () => void;
}

function Practice({ runner, copy, onSend, onEnd }: PracticeProps) {
  const text = useText();
  const taken = useValue(runner.taken);
  const sentence = text("practice.sentence");
  useEffect(() =>
    runner.practice(() => {
      onSend(sentence);
      onEnd();
    }),
  );
  // Nothing would happen: another app has these keys. The settings say so.
  if (taken.some((shortcut) => isSame(shortcut, copy))) return null;
  const { keyboard } = runner;
  return <ShortcutPractice {...{ shortcut: copy, keyboard, sentence }} onSkip={onEnd} />;
}
