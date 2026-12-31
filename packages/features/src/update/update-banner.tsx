import { Button } from "@sharely/ui";
import { Banner } from "../home/banner.tsx";
import { useValue } from "../hooks.ts";
import { useText } from "../locale.tsx";
import type { AppCore } from "../state/app.ts";
import type { Updates } from "../state/updates.ts";
import { progressOf } from "./update-text.ts";

/** Tells about a new version, on every screen where the person can start with it. */
export function UpdateBanner({ app }: { app: AppCore }) {
  if (!app.updates || app.updates.way === "on-start") return null;
  return <Available updates={app.updates} />;
}

function Available({ updates }: { updates: Updates }) {
  const text = useText();
  const state = useValue(updates.state);
  const postponed = useValue(updates.postponed);
  if (state.step === "available") {
    if (state.version === postponed) return null;
    return (
      <Banner
        action={
          <div className="flex gap-2">
            <Button size="sm" onClick={() => void updates.install()}>
              {text(updates.way === "restart" ? "update.now" : "update.download")}
            </Button>
            <Button size="sm" variant="ghost" onClick={updates.postpone}>
              {text("update.later")}
            </Button>
          </div>
        }
      >
        {text("update.available", { version: state.version })}
      </Banner>
    );
  }
  const progress = progressOf(text, state);
  // Without a version, the person has only looked for one in the settings, which say it there.
  if (!progress || !("version" in state) || state.version === null) return null;
  return (
    <Banner
      action={
        state.step === "failed" && (
          <Button size="sm" onClick={() => void updates.install()}>
            {text("update.again")}
          </Button>
        )
      }
    >
      {progress}
    </Banner>
  );
}
