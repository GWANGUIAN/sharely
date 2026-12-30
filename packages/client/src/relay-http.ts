import { err, ok, type Result } from "@sharely/core";
import type { ClockPort, TransportPort, TransportRequest } from "@sharely/platform";
import { type Bytes, ERROR_CODES, type ErrorCode, fromUtf8, parseBody } from "@sharely/protocol";
import * as z from "zod/mini";

export interface HttpError {
  /** `OFFLINE` when no answer came, which does not tell whether the relay got the request. */
  code: ErrorCode | "OFFLINE" | "ABORTED";
  retryAfterMs?: number | undefined;
}

const errorBody = z.object({
  code: z.catch(z.enum(ERROR_CODES), "UNKNOWN"),
  retryAfterMs: z.optional(z.number()),
});

const REQUEST_MS = 30_000;

/** One request with a time limit. A connection that died in silence would otherwise never end. */
export async function send(
  { transport }: { transport: TransportPort },
  clock: ClockPort,
  { signal, ...request }: TransportRequest,
  timeoutMs = REQUEST_MS,
): Promise<Result<Bytes, HttpError>> {
  if (signal?.aborted) return err({ code: "ABORTED" });
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  const cancelTimeout = clock.schedule(timeoutMs, abort);
  const answer = await transport.request({ ...request, signal: controller.signal });
  cancelTimeout();
  signal?.removeEventListener("abort", abort);
  if (!answer.ok) return err({ code: signal?.aborted ? "ABORTED" : "OFFLINE" });
  const { status, body } = answer.value;
  if (status < 300) return ok(body);
  const error = parseBody(errorBody, fromUtf8(body) ?? "");
  // Something in front of the relay answered, or the relay is starting.
  return err(error.ok ? error.value : { code: "UNAVAILABLE" });
}

export interface TokenSource {
  /** Null while there is no connection to get one from. `isRefused` asks for another one. */
  token(isRefused?: boolean): Promise<string | null>;
}

/** Requests of a connected device. */
export class RelayHttp {
  readonly #relay: { transport: TransportPort };
  readonly #clock: ClockPort;
  readonly #tokens: TokenSource;

  constructor(relay: { transport: TransportPort }, clock: ClockPort, tokens: TokenSource) {
    this.#relay = relay;
    this.#clock = clock;
    this.#tokens = tokens;
  }

  async request(request: TransportRequest, timeoutMs?: number): Promise<Result<Bytes, HttpError>> {
    const attempt = async (isRefused: boolean): Promise<Result<Bytes, HttpError>> => {
      const token = await this.#tokens.token(isRefused);
      if (token === null) return err({ code: "OFFLINE" });
      const headers = { Authorization: `Bearer ${token}` };
      return send(this.#relay, this.#clock, { ...request, headers }, timeoutMs);
    };
    const answer = await attempt(false);
    return !answer.ok && answer.error.code === "UNAUTHORIZED" ? attempt(true) : answer;
  }

  async json<Body>(
    request: TransportRequest,
    schema: z.ZodMiniType<Body>,
  ): Promise<Result<Body, HttpError>> {
    const answer = await this.request(request);
    return answer.ok ? parseBody(schema, fromUtf8(answer.value) ?? "") : answer;
  }
}
