import {
  type ConnectionState,
  createObservable,
  type Observable,
  type StopReason,
} from "@sharely/client";

export type Status =
  /** Not connected yet, or just lost the connection. Not worth a message. */
  | { step: "connecting" }
  | { step: "online" }
  /** An attempt has failed. Stays until a connection is there, also during the next attempts. */
  | { step: "offline" }
  /** Nothing happens until the person does something. */
  | { step: "stopped"; reason: Exclude<StopReason, "not-started" | "closed"> };

/** Leaves out what would only flicker: every short break and every attempt. */
export function trackStatus(connection: Observable<ConnectionState>) {
  const status = createObservable<Status>({ step: "connecting" });
  let wasReady = false;
  const look = () => {
    const state = connection.get();
    const next = nextStatus(state, status.get(), wasReady);
    if (state.step === "ready" || state.step === "disconnected") wasReady = state.step === "ready";
    if (next !== status.get()) status.set(next);
  };
  look();
  return { status, close: connection.subscribe(look) };
}

function nextStatus(state: ConnectionState, current: Status, wasReady: boolean): Status {
  switch (state.step) {
    case "ready":
      return current.step === "online" ? current : { step: "online" };
    case "disconnected":
      if (current.step === "offline") return current;
      return wasReady ? { step: "connecting" } : { step: "offline" };
    case "stopped":
      return state.reason === "not-started" || state.reason === "closed"
        ? { step: "connecting" }
        : { step: "stopped", reason: state.reason };
    default:
      return current.step === "stopped" ? { step: "connecting" } : current;
  }
}
