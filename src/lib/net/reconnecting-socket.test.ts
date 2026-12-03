import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type ReconnectInfo,
  ReconnectingSocket,
  type SocketStatus,
  type WebSocketLike,
} from "./reconnecting-socket";

/** A WebSocket that never touches the network; the test triggers events by hand. */
class FakeWebSocket implements WebSocketLike {
  readyState = 0; // CONNECTING
  onopen: WebSocketLike["onopen"] = null;
  onmessage: WebSocketLike["onmessage"] = null;
  onclose: WebSocketLike["onclose"] = null;
  onerror: WebSocketLike["onerror"] = null;
  sent: string[] = [];
  closeCalls = 0;

  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.closeCalls++;
    this.readyState = 3;
  }

  // ── Server-side events ──
  serverOpen() {
    this.readyState = 1;
    this.onopen?.(new Event("open"));
  }
  serverMessage(data: string) {
    this.onmessage?.({ data } as MessageEvent);
  }
  serverClose() {
    this.readyState = 3;
    this.onerror?.(new Event("error"));
    this.onclose?.({} as CloseEvent);
  }
}

const MAX_JITTER = () => 0.999999; // deterministic: always the upper bound of the backoff

function setup(staleAfterMs = 10_000, connectTimeoutMs = 10_000) {
  const sockets: FakeWebSocket[] = [];
  const statuses: Array<{ status: SocketStatus; info?: ReconnectInfo }> = [];
  const messages: unknown[] = [];
  const socket = new ReconnectingSocket({
    url: "wss://test",
    onOpen: (send) => send("SUBSCRIBE"),
    onMessage: (data) => messages.push(data),
    onStatus: (status, info) => statuses.push(info ? { status, info } : { status }),
    backoff: { random: MAX_JITTER },
    staleAfterMs,
    connectTimeoutMs,
    createSocket: () => {
      const ws = new FakeWebSocket();
      sockets.push(ws);
      return ws;
    },
  });
  const last = () => {
    const ws = sockets.at(-1);
    if (!ws) throw new Error("no socket created");
    return ws;
  };
  const statusNames = () => statuses.map((s) => s.status);
  return { socket, sockets, statuses, statusNames, messages, last };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("ReconnectingSocket: happy path", () => {
  it("connects, subscribes when opened, delivers messages", () => {
    const { socket, statusNames, messages, last } = setup();
    socket.start();
    expect(statusNames()).toEqual(["connecting"]);

    last().serverOpen();
    expect(statusNames()).toEqual(["connecting", "open"]);
    expect(last().sent).toEqual(["SUBSCRIBE"]);

    last().serverMessage("hello");
    expect(messages).toEqual(["hello"]);
  });
});

describe("ReconnectingSocket: reconnection", () => {
  it("when the server closes: reconnecting → waits → new socket → resubscribes", () => {
    const { socket, sockets, statuses, last } = setup();
    socket.start();
    last().serverOpen();
    last().serverMessage("x");
    last().serverClose();

    const reconnecting = statuses.at(-1);
    expect(reconnecting?.status).toBe("reconnecting");
    expect(reconnecting?.info).toMatchObject({ attempt: 1, retryInMs: 500 });

    vi.advanceTimersByTime(499);
    expect(sockets).toHaveLength(1); // not before the wait is over

    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(2);

    last().serverOpen();
    expect(last().sent).toEqual(["SUBSCRIBE"]); // subscription resent on the new connection
  });

  it("the wait grows with consecutive failures: 500 → 1000 → 2000 → 4000", () => {
    const { socket, statuses, last } = setup();
    socket.start();

    const waits: number[] = [];
    for (let i = 0; i < 4; i++) {
      last().serverClose(); // fails before it can even connect
      const info = statuses.at(-1)?.info;
      if (!info) throw new Error("expected reconnect info");
      waits.push(info.retryInMs);
      vi.advanceTimersByTime(info.retryInMs);
    }
    expect(waits).toEqual([500, 1000, 2000, 4000]);
  });

  it("the counter resets on the FIRST MESSAGE, not on open", () => {
    const { socket, statuses, last } = setup();
    socket.start();

    // Server accepts but closes immediately (e.g. under load): open → close, no message.
    last().serverOpen();
    last().serverClose();
    vi.advanceTimersByTime(500);
    last().serverOpen();
    last().serverClose();
    // Opening alone didn't reset the counter: the wait kept growing.
    expect(statuses.at(-1)?.info?.retryInMs).toBe(1000);

    // This time a real message arrives → healthy → counter resets.
    vi.advanceTimersByTime(1000);
    last().serverOpen();
    last().serverMessage("data");
    last().serverClose();
    expect(statuses.at(-1)?.info).toMatchObject({ attempt: 1, retryInMs: 500 });
  });

  it("late events from an old socket are ignored", () => {
    const { socket, sockets, messages, last } = setup();
    socket.start();
    const old = last();
    old.serverOpen();
    socket.simulateDrop();
    vi.advanceTimersByTime(500);
    expect(sockets).toHaveLength(2);

    old.serverMessage("stale"); // handlers were detached; this goes nowhere
    old.serverClose();
    expect(messages).toEqual([]);
    expect(sockets).toHaveLength(2); // no extra reconnect
  });

  it("retryNow skips the wait (e.g. on the 'online' event)", () => {
    const { socket, sockets, last } = setup();
    socket.start();
    last().serverClose();
    vi.advanceTimersByTime(100);
    socket.retryNow();
    expect(sockets).toHaveLength(2);
  });
});

describe("ReconnectingSocket: drop & watchdog", () => {
  it("simulateDrop (test button) closes the socket and goes through the reconnect path", () => {
    const { socket, sockets, statusNames, last } = setup();
    socket.start();
    const first = last();
    first.serverOpen();
    socket.simulateDrop();

    expect(first.closeCalls).toBe(1);
    expect(statusNames().at(-1)).toBe("reconnecting");
    vi.advanceTimersByTime(500);
    expect(sockets).toHaveLength(2);
  });

  it("watchdog: an 'open' but silent connection is dropped after staleAfterMs", () => {
    const { socket, sockets, statusNames, last } = setup(10_000);
    socket.start();
    last().serverOpen();
    last().serverMessage("x");

    vi.advanceTimersByTime(9_000);
    last().serverMessage("still alive"); // counter starts over
    vi.advanceTimersByTime(9_000);
    expect(statusNames().at(-1)).toBe("open");

    vi.advanceTimersByTime(2_000); // 11 s of silence
    expect(statusNames().at(-1)).toBe("reconnecting");
    expect(sockets[0]?.closeCalls).toBe(1);
  });
});

describe("ReconnectingSocket: connect timeout", () => {
  it("a handshake that never completes is abandoned after the timeout → reconnecting", () => {
    const { socket, sockets, statusNames } = setup(10_000, 10_000);
    socket.start();

    vi.advanceTimersByTime(9_999);
    expect(statusNames()).toEqual(["connecting"]); // still waiting

    vi.advanceTimersByTime(1);
    expect(statusNames().at(-1)).toBe("reconnecting");

    vi.advanceTimersByTime(500); // backoff for attempt 1
    expect(sockets).toHaveLength(2);
  });

  it("the abandoned socket is closed if it opens late, and can't take over", () => {
    const { socket, sockets, statusNames } = setup(10_000, 1_000);
    socket.start();
    const slow = sockets[0];
    vi.advanceTimersByTime(1_000);

    slow?.serverOpen(); // handshake finally completes, too late
    expect(slow?.closeCalls).toBe(1);
    expect(slow?.sent).toEqual([]); // no subscription sent on the abandoned socket
    expect(statusNames().at(-1)).toBe("reconnecting");
  });

  it("opening before the deadline cancels the timeout", () => {
    const { socket, statusNames, last } = setup(60_000, 10_000);
    socket.start();
    vi.advanceTimersByTime(9_000);
    last().serverOpen();
    last().serverMessage("x");
    vi.advanceTimersByTime(5_000); // past the original deadline
    expect(statusNames().at(-1)).toBe("open");
  });

  it("stop while connecting clears the deadline (no reconnect afterwards)", () => {
    const { socket, sockets, statusNames } = setup();
    socket.start();
    socket.stop();
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1);
    expect(statusNames().at(-1)).toBe("closed");
  });
});

describe("ReconnectingSocket: stop", () => {
  it("stop during the wait: no new socket is opened, status is closed", () => {
    const { socket, sockets, statusNames, last } = setup();
    socket.start();
    last().serverClose();
    socket.stop();
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1);
    expect(statusNames().at(-1)).toBe("closed");
  });

  it("stop while CONNECTING: socket is closed once it opens (no browser warning)", () => {
    const { socket, last } = setup();
    socket.start();
    const ws = last();
    socket.stop();
    expect(ws.closeCalls).toBe(0); // not closed while still connecting

    ws.serverOpen();
    expect(ws.closeCalls).toBe(1);
    expect(ws.sent).toEqual([]); // no subscription sent to a stopped socket
  });

  it("can start again after stop", () => {
    const { socket, sockets, statusNames } = setup();
    socket.start();
    socket.stop();
    socket.start();
    expect(sockets).toHaveLength(2);
    expect(statusNames()).toEqual(["connecting", "closed", "connecting"]);
  });
});
