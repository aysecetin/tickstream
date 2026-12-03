import { type BackoffOptions, computeBackoff } from "./backoff";

/** The subset of the browser WebSocket we use; a fake is injected in tests. */
export interface WebSocketLike {
  readonly readyState: number;
  onopen: ((ev: Event) => void) | null;
  onmessage: ((ev: MessageEvent) => void) | null;
  onclose: ((ev: CloseEvent) => void) | null;
  onerror: ((ev: Event) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

/** WebSocket.CONNECTING; written as a constant so it doesn't depend on the global in tests. */
const CONNECTING = 0;

export type SocketStatus = "connecting" | "open" | "reconnecting" | "closed";

export interface ReconnectInfo {
  /** Number of the upcoming attempt, starting at 1. */
  attempt: number;
  /** How long until the next attempt (ms). */
  retryInMs: number;
  /** Absolute time of the next attempt (Date.now() based), for the UI countdown. */
  retryAt: number;
}

export interface ReconnectingSocketOptions {
  url: string;
  /** Runs on every (re)connect: resend subscriptions here. */
  onOpen(send: (data: string) => void): void;
  onMessage(data: unknown): void;
  onStatus(status: SocketStatus, info?: ReconnectInfo): void;
  backoff?: BackoffOptions;
  /**
   * If no message arrives within this window, the connection is considered dead (ms).
   * Catches "silent" drops (half-open TCP, network switch).
   */
  staleAfterMs?: number;
  /**
   * If the handshake doesn't complete within this window, give up on the socket and go
   * through the normal reconnect path (ms). Without it, a handshake that hangs (e.g. packets
   * silently dropped) can leave the UI on "Connecting…" for a minute or more.
   */
  connectTimeoutMs?: number;
  createSocket?: (url: string) => WebSocketLike;
  now?: () => number;
}

const DEFAULT_STALE_AFTER_MS = 10_000;
const DEFAULT_CONNECT_TIMEOUT_MS = 10_000;

/**
 * A WebSocket that reconnects automatically.
 *
 *   connecting ──open──▶ open ──dropped / went silent──▶ reconnecting ──wait over──▶ connecting
 *       └──── handshake timed out ─────────────────────────▶ reconnecting
 *   any state ──stop()──▶ closed
 *
 * Design decisions:
 * - Exponential backoff + jitter: keeps a downed server from being hammered.
 * - The attempt counter resets on the first MESSAGE, not on open: if the server
 *   accepts and then immediately closes, the counter must not reset, or we'd loop
 *   on fast retries.
 * - Watchdog: no message for `staleAfterMs` → the socket is considered dead.
 * - Connect timeout: the watchdog only runs once open, so the handshake has its own deadline.
 * - Every socket gets its own handlers; events arriving late from an old socket are ignored.
 */
export class ReconnectingSocket {
  private readonly opts: ReconnectingSocketOptions;
  private readonly createSocket: (url: string) => WebSocketLike;
  private readonly now: () => number;
  private readonly staleAfterMs: number;
  private readonly connectTimeoutMs: number;

  private ws: WebSocketLike | null = null;
  private stopped = true;
  /** Consecutive failed attempts; the backoff input. */
  private attempt = 0;
  /** Has the current connection delivered at least one message? */
  private healthy = false;
  private lastMessageAt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private watchdogTimer: ReturnType<typeof setInterval> | null = null;
  private connectTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: ReconnectingSocketOptions) {
    this.opts = options;
    this.createSocket = options.createSocket ?? ((url) => new WebSocket(url));
    this.now = options.now ?? Date.now;
    this.staleAfterMs = options.staleAfterMs ?? DEFAULT_STALE_AFTER_MS;
    this.connectTimeoutMs = options.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS;
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.attempt = 0;
    this.connect();
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.clearTimers();
    if (this.ws) this.discard(this.ws);
    this.ws = null;
    this.opts.onStatus("closed");
  }

  /**
   * For the "drop connection" test button: simulates an abrupt network loss.
   * Unlike stop(), it goes through the reconnection path.
   */
  simulateDrop(): void {
    if (this.stopped || !this.ws) return;
    const ws = this.ws;
    this.discard(ws);
    this.handleClosed(ws);
  }

  /** E.g. on the browser's `online` event: skip the wait and retry now. */
  retryNow(): void {
    if (this.stopped || this.retryTimer === null) return;
    clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.connect();
  }

  private connect(): void {
    this.healthy = false;
    this.opts.onStatus("connecting");

    let ws: WebSocketLike;
    try {
      ws = this.createSocket(this.opts.url);
    } catch {
      // The constructor itself can throw (SecurityError from a CSP, blocked URL…).
      // Without this, no close event ever comes and the UI would say "Connecting…" forever.
      if (!this.stopped) this.scheduleReconnect();
      return;
    }
    this.ws = ws;

    // Handshake deadline: if it never opens, treat it like a drop.
    this.connectTimer = setTimeout(() => {
      this.connectTimer = null;
      if (this.ws !== ws) return;
      this.discard(ws);
      this.handleClosed(ws);
    }, this.connectTimeoutMs);

    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.clearConnectTimer();
      this.lastMessageAt = this.now();
      this.startWatchdog();
      this.opts.onStatus("open");
      this.opts.onOpen((data) => ws.send(data));
    };

    ws.onmessage = (event) => {
      if (this.ws !== ws) return;
      this.lastMessageAt = this.now();
      if (!this.healthy) {
        // First message: the connection really works; reset the backoff.
        this.healthy = true;
        this.attempt = 0;
      }
      this.opts.onMessage(event.data);
    };

    // An error is always followed by close; the reconnect decision is made there.
    ws.onerror = () => {};

    ws.onclose = () => this.handleClosed(ws);
  }

  private handleClosed(ws: WebSocketLike): void {
    if (this.ws !== ws) return; // late event from an old socket
    this.ws = null;
    this.clearConnectTimer();
    this.stopWatchdog();
    if (this.stopped) return;
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    const retryInMs = computeBackoff(this.attempt, this.opts.backoff);
    this.attempt++;
    this.opts.onStatus("reconnecting", {
      attempt: this.attempt,
      retryInMs,
      retryAt: this.now() + retryInMs,
    });
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.connect();
    }, retryInMs);
  }

  /**
   * Instead of resetting a timer on every message (~160/s), we record the last message
   * time and check it every second or so. Cheap.
   */
  private startWatchdog(): void {
    this.stopWatchdog();
    const checkEvery = Math.min(1000, this.staleAfterMs / 4);
    this.watchdogTimer = setInterval(() => {
      const ws = this.ws;
      if (!ws) return;
      if (this.now() - this.lastMessageAt > this.staleAfterMs) {
        // On a dead TCP connection close() may never deliver an onclose; don't wait for it.
        this.discard(ws);
        this.handleClosed(ws);
      }
    }, checkEvery);
  }

  private stopWatchdog(): void {
    if (this.watchdogTimer !== null) clearInterval(this.watchdogTimer);
    this.watchdogTimer = null;
  }

  private clearConnectTimer(): void {
    if (this.connectTimer !== null) clearTimeout(this.connectTimer);
    this.connectTimer = null;
  }

  private clearTimers(): void {
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.clearConnectTimer();
    this.stopWatchdog();
  }

  /**
   * Fully disconnects a socket: no more events reach us.
   * If it's still CONNECTING, it's closed as soon as it opens; calling close() right away
   * makes the browser log "WebSocket is closed before the connection is established".
   */
  private discard(ws: WebSocketLike): void {
    ws.onmessage = null;
    ws.onerror = null;
    ws.onclose = null;
    if (ws.readyState === CONNECTING) {
      ws.onopen = () => ws.close();
    } else {
      ws.onopen = null;
      ws.close();
    }
  }
}
