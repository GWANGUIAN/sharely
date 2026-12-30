import {
  createObservable,
  type GuestView,
  type Invitation,
  type InvitationState,
  type Observable,
  type Pictures,
  type SharelyClient,
} from "@sharely/client";
import type { Status } from "./status.ts";

export type InvitingState =
  | { step: "preparing" }
  /** `isReplaced`: the code changed because of wrong tries, not because time ran out. */
  | { step: "showing"; link: string; code: string; expiresAt: number; isReplaced: boolean }
  | { step: "comparing"; guest: GuestView; choices: readonly Pictures[] }
  /** The other device is let in, or asks its owner for the last time. */
  | { step: "adding"; guest: GuestView; isConfirming: boolean }
  /** Goes on by itself when there is a connection. */
  | { step: "offline" }
  | { step: "failed"; reason: InvitingFailure };

export type InvitingFailure =
  /** None of the pictures were the same. */
  | "mismatch"
  /** The other device stopped, or took too long. */
  | "left"
  | "full"
  /** The relay does not give out a code at the moment. */
  | "unavailable";

export interface AddedDevice {
  deviceId: string;
  guest: GuestView;
  /** With the QR code nobody on this device has agreed yet. */
  isUnasked: boolean;
}

export interface InvitingParts {
  client: SharelyClient;
  status: Observable<Status>;
  onAdded: (device: AddedDevice) => void;
}

/** Keeps a code that works on the screen for as long as it is open. */
export class Inviting {
  readonly state = createObservable<InvitingState>({ step: "preparing" });
  readonly #parts: InvitingParts;
  #invitation: Invitation | null = null;
  #unsubscribe: (() => void)[] = [];
  #isOpen = false;
  /** Asks for a code as soon as there is a connection. */
  #isWaiting = false;
  /** Pictures were on the screen for the current code. */
  #hasCompared = false;

  constructor(parts: InvitingParts) {
    this.#parts = parts;
  }

  open = () => {
    if (this.#isOpen) return;
    this.#isOpen = true;
    this.#unsubscribe.push(
      this.#parts.status.subscribe(() => {
        if (this.#isWaiting) this.#renew(false);
      }),
    );
    // One that was nearly done when the screen closed is still going on.
    if (!this.#invitation) this.#renew(false);
  };

  /** Takes the code back, so that it does not work any more. A device that is let in still gets in. */
  close = () => {
    if (!this.#isOpen) return;
    this.#isOpen = false;
    this.#isWaiting = false;
    for (const stop of this.#unsubscribe) stop();
    this.#unsubscribe = [];
    if (this.state.get().step === "adding") return;
    this.#drop();
    this.state.set({ step: "preparing" });
  };

  retry = () => {
    if (this.#isOpen) this.#renew(false);
  };

  choose(pictures: Pictures | null) {
    void this.#invitation?.choose(pictures);
  }

  get #isOnline() {
    return this.#parts.status.get().step === "online";
  }

  /** The first connection takes a moment. That is not the same as having none. */
  #wait() {
    this.#isWaiting = true;
    const isConnecting = this.#parts.status.get().step === "connecting";
    this.state.set({ step: isConnecting ? "preparing" : "offline" });
  }

  #drop() {
    const old = this.#invitation;
    this.#invitation = null;
    void old?.cancel();
  }

  #renew(isReplaced: boolean) {
    this.#drop();
    if (!this.#isOnline) return this.#wait();
    this.#isWaiting = false;
    // The old code stays on the screen until the new one is there.
    if (this.state.get().step !== "showing") this.state.set({ step: "preparing" });
    const invitation = this.#parts.client.invite();
    this.#invitation = invitation;
    this.#hasCompared = false;
    let before = invitation.state.get();
    invitation.state.subscribe(() => {
      const next = invitation.state.get();
      // Dropped ones still report that they were cancelled.
      if (this.#invitation === invitation) this.#follow(before, next, isReplaced);
      before = next;
    });
  }

  #follow(before: InvitationState, next: InvitationState, isReplaced: boolean) {
    switch (next.step) {
      case "preparing":
        return;
      case "showing":
        return this.state.set({ ...next, isReplaced });
      case "comparing":
        this.#hasCompared = true;
        return this.state.set(next);
      case "adding":
      case "confirming": {
        const { guest, step } = next;
        return this.state.set({ step: "adding", guest, isConfirming: step === "confirming" });
      }
      case "added": {
        const { deviceId, guest } = next;
        // People who picked pictures have looked at the other device.
        const isUnasked = !this.#hasCompared;
        this.#invitation = null;
        this.#parts.onAdded({ deviceId, guest, isUnasked });
        return this.state.set({ step: "preparing" });
      }
      case "failed":
        return this.#fail(before, next.reason);
    }
  }

  #fail(before: InvitationState, reason: Extract<InvitationState, { step: "failed" }>["reason"]) {
    if (!this.#isOpen) {
      this.#invitation = null;
      return this.state.set({ step: "preparing" });
    }
    const isUnused = before.step === "preparing" || before.step === "showing";
    if (isUnused && reason === "expired") return this.#renew(false);
    if (before.step === "showing" && reason === "aborted") return this.#renew(true);
    this.#invitation = null;
    if (reason === "offline" && !this.#isOnline) return this.#wait();
    this.state.set({ step: "failed", reason: failureOf(reason, isUnused) });
  }
}

function failureOf(reason: string, isUnused: boolean): InvitingFailure {
  if (reason === "pictures-differ") return "mismatch";
  if (reason === "too-many-devices") return "full";
  return isUnused || reason === "refused" || reason === "offline" ? "unavailable" : "left";
}
