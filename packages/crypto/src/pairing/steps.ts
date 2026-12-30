import { err, type Result } from "@sharely/core";

export type PairingFailure =
  | "expired"
  /** A message that does not belong to the current step. */
  | "out-of-order"
  /** Someone changed a message, or the QR code was not the one on the screen. */
  | "not-authentic"
  | "pictures-differ"
  /** The person cancelled here. */
  | "cancelled"
  /** The other device, or the relay in its name, stopped. */
  | "aborted";

export interface Failed {
  step: "failed";
  reason: PairingFailure;
}
/** A message is being checked. Nothing else is accepted meanwhile. */
export interface Checking {
  step: "checking";
}

/**
 * Holds the one current step of a connection. A step can be used once: it is taken before any work
 * starts, and every error ends the connection for good.
 */
export class Steps<Step extends { step: string }> {
  #current: Step | Checking | Failed;
  readonly #expiresAt: number;
  readonly #now: () => number;

  constructor(first: Step, expiresAt: number, now: () => number) {
    this.#current = first;
    this.#expiresAt = expiresAt;
    this.#now = now;
  }

  get current(): Step | Checking | Failed {
    return this.#current;
  }

  fail(reason: PairingFailure): Result<never, PairingFailure> {
    if (this.#current.step !== "failed") this.#current = { step: "failed", reason };
    return err(reason);
  }

  /** Runs `work` on the current step and moves to the step it returns. */
  async advance<Name extends Step["step"], Next extends Step>(
    expected: Name,
    work: (step: Extract<Step, { step: Name }>) => Promise<Result<Next, PairingFailure>>,
  ): Promise<Result<Next, PairingFailure>> {
    const step = this.#current;
    if (step.step === "failed") return err((step as Failed).reason);
    if (step.step !== expected) return this.fail("out-of-order");
    if (this.#now() >= this.#expiresAt) return this.fail("expired");
    this.#current = { step: "checking" };
    const next = await work(step as Extract<Step, { step: Name }>);
    // `fail` may have been called while the work was running.
    const interrupted = this.#current as Step | Checking | Failed;
    if (interrupted.step === "failed") return err((interrupted as Failed).reason);
    if (!next.ok) return this.fail(next.error);
    this.#current = next.value;
    return next;
  }
}
