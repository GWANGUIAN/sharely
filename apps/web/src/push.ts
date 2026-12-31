import { createObservable, type Observable } from "@sharely/client";
import type { AppCore } from "@sharely/features";
import type { TransportPort, Unsubscribe } from "@sharely/platform";
import { type PushAddress, parseBody, pushKeyResponse } from "@sharely/protocol";

export type PushState = "off" | "connecting" | "on" | "failed";

export interface Push {
  /** Whether the relay can wake this phone. `off` without permission or without a space. */
  readonly state: Observable<PushState>;
  retry(): void;
}

/** Apple can take long, and sometimes never answers. */
const SUBSCRIBE_MS = 20_000;

export interface PushParts {
  app: Pick<AppCore, "phase" | "setPushAddress">;
  transport: Pick<TransportPort, "request">;
  registration: Promise<ServiceWorkerRegistration | null>;
}

/**
 * Asks Apple for an address and tells the relay, once in each start of the app, and again when the
 * person allows notifications or connects to another space. The relay forgets dead addresses.
 */
export function followPush({ app, transport, registration }: PushParts): Push {
  const state = createObservable<PushState>("off");
  let told: string | null = null;
  let isTelling = false;
  let stops: Unsubscribe[] = [];

  const tell = async () => {
    const phase = app.phase.get();
    const space = phase.step === "home" ? phase.space : null;
    if (space?.permission.get() !== "granted") return state.set("off");
    if (isTelling || told === space.id || space.status.get().step !== "online") return;
    isTelling = true;
    state.set("connecting");
    const address = await inTime(subscribe(registration, transport));
    const isTold = address !== null && (await app.setPushAddress(address));
    isTelling = false;
    if (isTold) told = space.id;
    const now = app.phase.get();
    // The space changed meanwhile, which asked for nothing because this was still at work.
    if (now.step !== "home" || now.space !== space) return void tell();
    state.set(isTold ? "on" : "failed");
  };

  const followSpace = () => {
    for (const stop of stops) stop();
    stops = [];
    const phase = app.phase.get();
    if (phase.step === "home") {
      const { permission, status } = phase.space;
      stops = [permission.subscribe(() => void tell()), status.subscribe(() => void tell())];
    }
    // Nobody is there any more who could be told, so Apple may forget this phone.
    if (phase.step === "start") {
      told = null;
      void unsubscribe(registration);
    }
    void tell();
  };
  app.phase.subscribe(followSpace);
  followSpace();
  return { state, retry: () => void tell() };
}

async function inTime<Value>(work: Promise<Value | null>): Promise<Value | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLate = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), SUBSCRIBE_MS);
  });
  const value = await Promise.race([work, tooLate]);
  clearTimeout(timer);
  return value;
}

async function subscribe(
  registration: PushParts["registration"],
  transport: PushParts["transport"],
): Promise<PushAddress | null> {
  const manager = (await registration)?.pushManager;
  const answer = await transport.request({ method: "GET", path: "/v1/push/key" });
  if (!manager || !answer.ok || answer.value.status !== 200) return null;
  const body = parseBody(pushKeyResponse, new TextDecoder().decode(answer.value.body));
  if (!body.ok) return null;
  const { publicKey } = body.value;
  try {
    // `subscribe` waits for an active worker by itself only in some browsers.
    await navigator.serviceWorker.ready;
    const existing = await manager.getSubscription();
    const isSameKey = toBase64Url(existing?.options.applicationServerKey ?? null) === publicKey;
    if (existing && !isSameKey) await existing.unsubscribe();
    const subscription =
      existing && isSameKey
        ? existing
        : await manager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
    return addressOf(subscription);
  } catch {
    return null; // Apple cannot be reached, or the person took the permission back.
  }
}

function addressOf(subscription: PushSubscription): PushAddress | null {
  const p256dh = toBase64Url(subscription.getKey("p256dh"));
  const auth = toBase64Url(subscription.getKey("auth"));
  const { endpoint } = subscription;
  return p256dh && auth ? { kind: "web-push", endpoint, p256dh, auth } : null;
}

async function unsubscribe(registration: PushParts["registration"]) {
  try {
    await (await (await registration)?.pushManager?.getSubscription())?.unsubscribe();
  } catch {
    return; // Apple cannot be reached. The relay does not know the address any more anyway.
  }
}

function toBase64Url(bytes: ArrayBuffer | null): string | null {
  if (!bytes) return null;
  const binary = String.fromCharCode(...new Uint8Array(bytes));
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
