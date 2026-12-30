import { type AppCore, useText } from "@sharely/features";
import type { LifecyclePort } from "@sharely/platform";
import { Button, Switch } from "@sharely/ui";
import { type ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import * as z from "zod/mini";
import { ignored, type Native, run } from "../native/native.ts";
import type { Started } from "../ports.ts";
import { findUpdate, type NewVersion } from "../update.ts";

interface PhoneSettingsProps {
  native: Native;
  app: AppCore;
  started: Started;
  lifecycle: LifecyclePort;
}

/** What only an Android phone has. At the end of the settings. */
export function PhoneSettings({ native, app, started, lifecycle }: PhoneSettingsProps) {
  const text = useText();
  return (
    <section className="flex flex-col gap-6">
      <h2 className="font-semibold text-heading">{text("phone.title")}</h2>
      <Part title={text("phone.tile")} body={text("phone.tileBody")}>
        {started.canAskForTile ? (
          <Button onClick={() => void run(native, { do: "add-tile" }, ignored)}>
            {text("phone.tileAdd")}
          </Button>
        ) : (
          <p className="text-label">{text("phone.tileManual")}</p>
        )}
      </Part>
      <AutoShare native={native} app={app} lifecycle={lifecycle} />
      <Updates app={app} version={started.version} />
    </section>
  );
}

function Part({ title, body, children }: { title: string; body: string; children: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-2">
      <h3 className="font-semibold text-body">{title}</h3>
      <p className="text-label text-muted">{body}</p>
      {children}
    </div>
  );
}

type AutoShareProps = Pick<PhoneSettingsProps, "native" | "app" | "lifecycle">;

/** An experiment that needs a strong permission, so it says first what that lets an app see. */
function AutoShare({ native, app, lifecycle }: AutoShareProps) {
  const text = useText();
  const { autoShare } = useSyncExternalStore(app.preferences.subscribe, app.preferences.get);
  const [isAllowed, setAllowed] = useState<boolean | null>(null);

  // Asked again whenever the person comes back, because it is changed in the system's settings.
  useEffect(() => {
    let isCurrent = true;
    const look = async () => {
      const answer = await native.call({ do: "auto-share-allowed" }, z.boolean());
      if (isCurrent) setAllowed(answer.ok && answer.value.value);
    };
    void look();
    const stop = lifecycle.subscribe((event) => {
      if (event === "resumed") void look();
    });
    return () => {
      isCurrent = false;
      stop();
    };
  }, [native, lifecycle]);

  return (
    <div className="flex flex-col gap-3">
      <Switch
        label={text("phone.autoShare")}
        description={text("phone.autoShareBody")}
        checked={autoShare}
        onCheckedChange={(isOn) => void app.changePreferences({ autoShare: isOn })}
      />
      {autoShare && isAllowed === false && (
        <div
          role="status"
          className="flex flex-col items-start gap-3 rounded-brand-card border border-line-strong p-4"
        >
          <p className="font-semibold text-body">{text("phone.accessTitle")}</p>
          <p className="text-label text-muted">{text("phone.accessBody")}</p>
          <Button onClick={() => void run(native, { do: "open-accessibility" }, ignored)}>
            {text("phone.accessOpen")}
          </Button>
          <p className="text-label text-muted">{text("phone.accessRestricted")}</p>
          <Button onClick={() => void run(native, { do: "open-app-info" }, ignored)}>
            {text("phone.appInfo")}
          </Button>
        </div>
      )}
    </div>
  );
}

type Found = "asking" | "latest" | "failed" | NewVersion | null;

function Updates({ app, version }: { app: AppCore; version: string }) {
  const text = useText();
  const [found, setFound] = useState<Found>(null);
  const look = async () => {
    setFound("asking");
    const answer = await findUpdate(version);
    setFound(answer.ok ? (answer.value ?? "latest") : "failed");
  };
  if (found !== null && typeof found === "object") {
    const title = text("phone.newVersion", { version: found.version });
    return (
      <Part title={title} body={text("phone.updateBody")}>
        <Button onClick={() => void app.ports.opener.openLink(found.url)}>
          {text("phone.download")}
        </Button>
      </Part>
    );
  }
  return (
    <div className="flex flex-col items-start gap-2">
      <p className="text-label text-muted">{text("phone.version", { version })}</p>
      <Button disabled={found === "asking"} onClick={() => void look()}>
        {text("phone.checkUpdate")}
      </Button>
      <p role="status" className="text-label empty:hidden">
        {found === "latest" && text("phone.upToDate")}
        {found === "failed" && text("update.failed")}
      </p>
    </div>
  );
}
