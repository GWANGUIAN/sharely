import {
  type CreateSpaceError,
  createObservable,
  createSpace,
  type JoinFailure,
  type Joining,
  type JoiningState,
  joinSpace,
  type Pictures,
  type RecoverSpaceError,
  recoverSpace,
} from "@sharely/client";
import type { StartEntry } from "../pairing/start-entry.ts";
import type { AppPorts } from "./ports.ts";

export type ValidEntry = Extract<StartEntry, { kind: "code" | "key" | "recovery" }>;
export const isValid = (entry: StartEntry): entry is ValidEntry =>
  entry.kind === "code" || entry.kind === "key" || entry.kind === "recovery";

/** What is wrong with the text in the field. */
export type StartProblem = "keyRejected" | "keyUsed" | "codeWrong" | "tooManyTries" | "offline";

/** Why an earlier attempt or connection ended. */
export type StartNotice =
  | "cancelled"
  | "unconfirmed"
  | "expired"
  | "unsafe"
  | "interrupted"
  | "refused"
  | "recoveryUnknown"
  | "update"
  | "storageFull"
  | "storageUnavailable";

export type StartState =
  | { step: "entry"; isBusy: boolean; problem: StartProblem | null; notice: StartNotice | null }
  | { step: "scan"; camera: "ready" | "denied" | "offline" | "wrong" }
  /** The person has to agree, because it cuts off all other devices. */
  | { step: "recover"; isBusy: boolean; problem: StartProblem | null }
  /** The QR code was read. */
  | { step: "connecting" }
  /** The other device has to pick them, and then the person says whether it is connected. */
  | { step: "pictures"; pictures: Pictures; isConfirming: boolean };

type Outcome =
  | { problem: StartProblem }
  | { notice: StartNotice }
  /** It is in a space already, so there is nothing to do. */
  | "joined"
  /** The person did it. */
  | "nothing";

const joinOutcomes: Record<JoinFailure, Outcome> = {
  expired: { notice: "expired" },
  "out-of-order": { notice: "unsafe" },
  "not-authentic": { notice: "unsafe" },
  "pictures-differ": { notice: "unconfirmed" },
  cancelled: "nothing",
  aborted: { notice: "cancelled" },
  "storage-full": { notice: "storageFull" },
  "storage-unavailable": { notice: "storageUnavailable" },
  offline: { problem: "offline" },
  "not-a-code": { problem: "codeWrong" },
  "code-unknown": { problem: "codeWrong" },
  "too-many-tries": { problem: "tooManyTries" },
  "upgrade-required": { notice: "update" },
  "already-joined": "joined",
};

const createOutcomes: Record<CreateSpaceError, Outcome> = {
  "storage-full": { notice: "storageFull" },
  "storage-unavailable": { notice: "storageUnavailable" },
  offline: { problem: "offline" },
  "key-invalid": { problem: "keyRejected" },
  "key-used": { problem: "keyUsed" },
  "too-many-tries": { problem: "tooManyTries" },
  "upgrade-required": { notice: "update" },
  "already-joined": "joined",
  refused: { notice: "refused" },
};

const recoverOutcomes: Record<RecoverSpaceError, Outcome> = {
  "storage-full": { notice: "storageFull" },
  "storage-unavailable": { notice: "storageUnavailable" },
  offline: { problem: "offline" },
  "not-a-code": { notice: "recoveryUnknown" },
  "code-unknown": { notice: "recoveryUnknown" },
  "too-many-tries": { problem: "tooManyTries" },
  "upgrade-required": { notice: "update" },
  "already-joined": "joined",
  refused: { notice: "refused" },
};

export interface StartParts {
  ports: AppPorts;
  notice: StartNotice | null;
  /** This device is in a space. `isNew` when it is the only one there. */
  onJoined: (isNew: boolean) => void;
}

const entry = (change: { problem?: StartProblem; notice?: StartNotice | null } = {}) =>
  ({ step: "entry", isBusy: false, problem: null, notice: null, ...change }) as const;

/** From the first screen until this device is in a space. */
export class Start {
  readonly state;
  readonly canScan: boolean;
  readonly #parts: StartParts;
  /** Not in the state: nothing has to show it. */
  #recoveryCode: string | null = null;
  #joining: Joining | null = null;
  #camera: AbortController | null = null;

  constructor(parts: StartParts) {
    this.#parts = parts;
    this.canScan = parts.ports.scanner !== null;
    this.state = createObservable<StartState>(entry({ notice: parts.notice }));
  }

  /** Gets a complete code or key. */
  async enter(start: ValidEntry): Promise<void> {
    const state = this.state.get();
    if (state.step !== "entry" || state.isBusy) return;
    if (start.kind === "recovery") {
      this.#recoveryCode = start.code;
      return this.state.set({ step: "recover", isBusy: false, problem: null });
    }
    this.state.set({ ...entry(), isBusy: true });
    if (start.kind === "code") return this.#join(start.code, false);
    const { client, device } = this.#parts.ports;
    const created = await createSpace(client, { registrationKey: start.key, device });
    if (created.ok) this.#parts.onJoined(true);
    else this.#end(createOutcomes[created.error]);
  }

  /** The person agrees to come back with the code that was entered. */
  recover = async () => {
    const state = this.state.get();
    const code = this.#recoveryCode;
    if (state.step !== "recover" || state.isBusy || code === null) return;
    this.state.set({ step: "recover", isBusy: true, problem: null });
    const { client, device } = this.#parts.ports;
    const recovered = await recoverSpace(client, { code, device });
    if (recovered.ok) {
      this.#recoveryCode = null;
      return this.#parts.onJoined(true);
    }
    const outcome = recoverOutcomes[recovered.error];
    if (typeof outcome === "object" && "problem" in outcome) {
      return this.state.set({ step: "recover", isBusy: false, problem: outcome.problem });
    }
    this.#recoveryCode = null;
    this.#end(outcome);
  };

  scan = async () => {
    const { scanner } = this.#parts.ports;
    if (!scanner) return;
    this.#stopCamera();
    const camera = new AbortController();
    this.#camera = camera;
    this.state.set({ step: "scan", camera: "ready" });
    const scanned = await scanner.scan(camera.signal);
    if (this.#camera !== camera) return;
    this.#camera = null;
    if (scanned.ok) return this.#join(scanned.value, true);
    if (scanned.error === "cancelled") return this.back();
    this.state.set({ step: "scan", camera: "denied" });
  };

  back = () => {
    this.#stopCamera();
    this.#recoveryCode = null;
    this.state.set(entry());
  };

  /** The screen is gone. */
  leave = () => this.#stopCamera();

  cancel = () => {
    this.#joining?.cancel();
  };

  confirm = (isConnected: boolean) => {
    void this.#joining?.confirm(isConnected);
  };

  #join(from: string, isScanned: boolean) {
    const { client, device } = this.#parts.ports;
    if (isScanned) this.state.set({ step: "connecting" });
    const joining = joinSpace(client, { from, device });
    this.#joining = joining;
    const look = () => {
      if (this.#joining === joining) this.#follow(joining.state.get(), isScanned);
    };
    joining.state.subscribe(look);
    look();
  }

  #follow(state: JoiningState, isScanned: boolean) {
    switch (state.step) {
      case "connecting":
        return;
      case "waiting":
      case "confirming": {
        const { pictures, step } = state;
        if (!pictures) return;
        return this.state.set({
          step: "pictures",
          pictures,
          isConfirming: step === "confirming",
        });
      }
      case "joined":
        this.#joining = null;
        return this.#parts.onJoined(false);
      case "failed":
        this.#joining = null;
        return isScanned ? this.#endScan(state.reason) : this.#end(this.#codeOutcome(state.reason));
    }
  }

  /** Once the pictures were there, the field is not on the screen, so a problem of it says little. */
  #codeOutcome(reason: JoinFailure): Outcome {
    const hadPictures = this.state.get().step === "pictures";
    if (hadPictures && reason === "offline") return { notice: "interrupted" };
    return joinOutcomes[reason];
  }

  #endScan(reason: JoinFailure) {
    if (reason === "offline") return this.state.set({ step: "scan", camera: "offline" });
    if (reason === "not-a-code") return this.state.set({ step: "scan", camera: "wrong" });
    if (reason === "code-unknown") return this.#end({ notice: "expired" });
    this.#end(joinOutcomes[reason]);
  }

  #end(outcome: Outcome) {
    if (outcome === "joined") return this.#parts.onJoined(false);
    this.state.set(entry(outcome === "nothing" ? {} : outcome));
  }

  #stopCamera() {
    const camera = this.#camera;
    this.#camera = null;
    camera?.abort();
  }
}
