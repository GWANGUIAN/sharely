import type { AppCore } from "@sharely/features";
import type { Unsubscribe } from "@sharely/platform";
import * as z from "zod/mini";
import type { Native } from "./native/native.ts";

/**
 * Tells the relay where to wake this phone, once in each start of the app and whenever Firebase
 * changes the address. The relay forgets addresses that do not work any more.
 */
export async function followPush(native: Native, app: AppCore): Promise<void> {
  let installationId: string | null = null;
  let told: string | null = null;
  let isTelling = false;

  const tell = async () => {
    const space = app.phase.get();
    if (space.step !== "home" || space.space.status.get().step !== "online") return;
    const address = `${space.space.id} ${installationId}`;
    if (installationId === null || isTelling || told === address) return;
    isTelling = true;
    if (await app.setPushAddress({ kind: "fcm", installationId })) told = address;
    isTelling = false;
  };
  let stop: Unsubscribe = () => undefined;
  const followSpace = () => {
    stop();
    const phase = app.phase.get();
    stop =
      phase.step === "home" ? phase.space.status.subscribe(() => void tell()) : () => undefined;
    void tell();
  };
  native.subscribe((event) => {
    if (event.type !== "push-id") return;
    installationId = event.id;
    void tell();
  });
  app.phase.subscribe(followSpace);
  const saved = await native.call({ do: "push-id" }, z.nullable(z.string()));
  if (saved.ok) installationId ??= saved.value.value;
  followSpace();
}
