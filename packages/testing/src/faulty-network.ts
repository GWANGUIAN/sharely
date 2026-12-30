import { err } from "@sharely/core";
import type {
  ClockPort,
  TransportError,
  TransportPort,
  TransportResponse,
  TransportSocket,
} from "@sharely/platform";

type Answer = Awaited<ReturnType<TransportPort["request"]>>;

export interface FaultyNetworkOptions {
  clock: ClockPort;
  /** From `createRandom`, so that the same faults happen again. */
  random: () => number;
  /** Shortest and longest way in one direction. Requests can overtake each other, messages cannot. */
  latencyMs?: readonly [number, number];
  /** How often, from 0 to 1, a message or a request breaks its connection. */
  lossRate?: number;
}

/** The network of one device, between it and the relay. */
export interface FaultyNetwork extends TransportPort {
  lossRate: number;
  /** Counts what the device tried, for tests that something is not repeated. */
  readonly tried: { requests: string[]; connections: number };
  /** Breaks every connection and request. What was on the way is lost, in both directions. */
  cut(): void;
  /** Like `cut`, and nothing new gets through until `online`. */
  offline(): void;
  online(): void;
  /**
   * What a sleeping computer finds when it wakes up: everything that was open is dead, but nobody
   * says so. Only new connections work.
   */
  freeze(): void;
}

/** One connection or request. `lose` tells the device; `freeze` leaves it waiting. */
interface Open {
  lose(): void;
  freeze(): void;
}

const LOST = 1006;

export function createFaultyNetwork(
  relay: TransportPort,
  options: FaultyNetworkOptions,
): FaultyNetwork {
  const { clock, random, latencyMs = [5, 50] } = options;
  const open = new Set<Open>();
  const tried = { requests: [] as string[], connections: 0 };
  let isOnline = true;
  const latency = () => latencyMs[0] + random() * (latencyMs[1] - latencyMs[0]);

  const network: FaultyNetwork = {
    lossRate: options.lossRate ?? 0,
    tried,
    cut() {
      for (const each of [...open]) each.lose();
    },
    offline() {
      isOnline = false;
      network.cut();
    },
    online() {
      isOnline = true;
    },
    freeze() {
      for (const each of [...open]) each.freeze();
    },

    request(request) {
      const { signal } = request;
      tried.requests.push(`${request.method} ${request.path}`);
      return new Promise<Answer>((resolve) => {
        let isFrozen = false;
        const settle = (answer: Answer) => {
          open.delete(entry);
          resolve(answer);
        };
        const fail = (error: TransportError) => settle(err(error));
        const entry: Open = {
          lose: () => fail("unreachable"),
          freeze: () => {
            isFrozen = true;
          },
        };
        open.add(entry);
        if (signal?.aborted) return fail("aborted");
        signal?.addEventListener("abort", () => fail("aborted"), { once: true });
        const isLive = () => open.has(entry) && !isFrozen;
        const isLost = () => !isOnline || random() < network.lossRate;

        clock.schedule(latency(), async () => {
          if (!isLive()) return;
          if (isLost()) return fail("unreachable");
          const answer = await relay.request(request);
          clock.schedule(latency(), () => {
            if (!isLive()) return;
            // The relay did it, but the device cannot know that.
            if (isLost()) fail("unreachable");
            else settle(copyOf(answer));
          });
        });
      });
    },

    connect(path, listener) {
      tried.connections += 1;
      return new Promise((resolve) => {
        let socket: TransportSocket | null = null;
        let state: "opening" | "open" | "frozen" | "closed" = "opening";
        /** The device has hung up. What it sent before still arrives, as with a real WebSocket. */
        let isClosing = false;
        const busyUntil = { up: 0, down: 0 };
        /** Keeps the order of one connection. */
        const travel = (way: "up" | "down", arrive: () => void) => {
          busyUntil[way] = Math.max(busyUntil[way], clock.now() + latency());
          clock.schedule(busyUntil[way] - clock.now(), arrive);
        };
        const lose = () => {
          const before = state;
          state = "closed";
          open.delete(entry);
          if (before === "opening") resolve(err("unreachable"));
          if (before === "closed") return;
          socket?.close();
          if (before === "open" && !isClosing) listener.onClose(LOST);
        };
        const entry: Open = {
          lose,
          freeze: () => {
            // The relay keeps its end, as it does not know either.
            state = "frozen";
          },
        };
        open.add(entry);

        clock.schedule(latency(), async () => {
          if (state !== "opening") return;
          if (!isOnline || random() < network.lossRate) return lose();
          const connected = await relay.connect(path, {
            onMessage: (text) =>
              travel("down", () => {
                if (state !== "open") return;
                if (random() < network.lossRate) lose();
                else if (!isClosing) listener.onMessage(text);
              }),
            onClose: (code) =>
              travel("down", () => {
                if (state !== "open") return;
                state = "closed";
                open.delete(entry);
                if (!isClosing) listener.onClose(code);
              }),
          });
          if (!connected.ok) return lose();
          socket = connected.value;
          if (state !== "opening") return socket.close();
          state = "open";
          const { send, close } = connected.value;
          resolve({
            ok: true,
            value: {
              send: (text) =>
                travel("up", () => {
                  if (state !== "open") return;
                  if (random() < network.lossRate) lose();
                  else send(text);
                }),
              close: () => {
                isClosing = true;
                travel("up", () => {
                  if (state !== "open") return;
                  state = "closed";
                  open.delete(entry);
                  close();
                });
              },
            },
          });
        });
      });
    },
  };
  return network;
}

/** The device may write into what it got, and the relay must not notice. */
const copyOf = (answer: Answer): Answer => {
  if (!answer.ok) return answer;
  const { status, body }: TransportResponse = answer.value;
  return { ok: true, value: { status, body: body.slice() } };
};
