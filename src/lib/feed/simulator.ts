import { changePct } from "./parse";
import type { TickSource, TickSourceHandlers } from "./source";
import type { Tick } from "./types";

export const SIM_MIN_RATE = 10;
export const SIM_MAX_RATE = 1000;
export const SIM_DEFAULT_RATE = 100;

/** Rough starting prices; keeps the simulation looking realistic. */
const BASE_PRICES: Record<string, number> = {
  "BTC-USD": 53300,
  "ETH-USD": 1536,
  "SOL-USD": 65.6,
  "XRP-USD": 0.885,
  "DOGE-USD": 0.0545,
  "ADA-USD": 0.137,
  "AVAX-USD": 6.05,
  "LINK-USD": 8.38,
  "DOT-USD": 0.614,
  "LTC-USD": 39.8,
  "BCH-USD": 198,
  "UNI-USD": 4.41,
  "ATOM-USD": 1.09,
  "XLM-USD": 0.114,
  "NEAR-USD": 3.1,
  "AAVE-USD": 88.4,
  "ETC-USD": 5.19,
  "FIL-USD": 0.476,
  "ALGO-USD": 0.094,
  "SHIB-USD": 0.00000344,
};

/** Max per-message move: ±0.08%. */
const MAX_STEP = 0.0008;

/**
 * When the tab is in the background, the browser throttles timers to ~1/s.
 * Without a cap, returning to the tab would dump thousands of "missed" messages
 * at once. Like a real exchange, missed updates are dropped, not replayed.
 */
const MAX_CATCH_UP_MS = 250;

interface SimState {
  price: number;
  open24h: number;
  volume24h: number;
}

export interface SimulatorOptions {
  rate?: number;
  /** How often the generator wakes up. */
  intervalMs?: number;
  /** Injectable in tests so results are deterministic. */
  random?: () => number;
  now?: () => number;
  /**
   * How a single message is delivered. Default: each message in its own task
   * (macrotask), just like a real WebSocket message.
   * Tests inject a synchronous dispatcher.
   */
  dispatch?: (emit: () => void) => void;
}

export function clampRate(rate: number): number {
  if (!Number.isFinite(rate)) return SIM_DEFAULT_RATE;
  return Math.min(SIM_MAX_RATE, Math.max(SIM_MIN_RATE, Math.round(rate)));
}

/**
 * Runs each callback in a separate task via MessageChannel.
 * Why not setTimeout(fn, 0)? Nested setTimeout calls are clamped to 4 ms,
 * which can't reach 1000/s. MessageChannel isn't clamped.
 */
function createTaskDispatcher(): {
  dispatch: (emit: () => void) => void;
  dispose: () => void;
} {
  const queue: Array<() => void> = [];
  const channel = new MessageChannel();
  channel.port1.onmessage = () => queue.shift()?.();
  return {
    dispatch: (emit) => {
      queue.push(emit);
      channel.port2.postMessage(null);
    },
    dispose: () => {
      queue.length = 0;
      channel.port1.close();
      channel.port2.close();
    },
  };
}

/**
 * Fake data source producing 10–1000 updates per second.
 * Implements the same TickSource interface as CoinbaseFeed; the UI can't tell them apart.
 */
export class SimulatorFeed implements TickSource {
  private readonly productIds: readonly string[];
  private readonly handlers: TickSourceHandlers;
  private readonly intervalMs: number;
  private readonly random: () => number;
  private readonly now: () => number;
  private readonly customDispatch: ((emit: () => void) => void) | undefined;

  private rate: number;
  private timer: ReturnType<typeof setInterval> | null = null;
  private taskDispatcher: ReturnType<typeof createTaskDispatcher> | null = null;
  private lastPumpAt = 0;
  /** Fractional message carried to the next pump (e.g. 2.5 → emit 2, carry 0.5). */
  private carry = 0;
  private readonly states = new Map<string, SimState>();

  constructor(
    productIds: readonly string[],
    handlers: TickSourceHandlers,
    options: SimulatorOptions = {},
  ) {
    this.productIds = productIds;
    this.handlers = handlers;
    this.rate = clampRate(options.rate ?? SIM_DEFAULT_RATE);
    this.intervalMs = options.intervalMs ?? 10;
    this.random = options.random ?? Math.random;
    this.now = options.now ?? (() => performance.now());
    this.customDispatch = options.dispatch;

    for (const id of productIds) {
      const price = BASE_PRICES[id] ?? 1;
      this.states.set(id, {
        price,
        open24h: price * (1 + (this.random() - 0.5) * 0.1), // ±5% opening
        volume24h: (5_000_000 / price) * (0.5 + this.random()),
      });
    }
  }

  get isRunning(): boolean {
    return this.timer !== null;
  }

  start(): void {
    if (this.timer) return;
    if (!this.customDispatch) this.taskDispatcher = createTaskDispatcher();
    this.lastPumpAt = this.now();
    this.carry = 0;
    this.timer = setInterval(() => this.pump(), this.intervalMs);
    this.handlers.onStatus("open");
  }

  stop(): void {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = null;
    this.taskDispatcher?.dispose(); // drop queued, undelivered messages
    this.taskDispatcher = null;
    this.handlers.onStatus("closed");
  }

  /** Changes the rate on the fly; no restart needed. */
  setRate(rate: number): void {
    this.rate = clampRate(rate);
  }

  /** How many messages are due since the last wake-up? Emit that many. */
  private pump(): void {
    const now = this.now();
    const elapsed = Math.min(now - this.lastPumpAt, MAX_CATCH_UP_MS);
    this.lastPumpAt = now;

    const exact = (elapsed / 1000) * this.rate + this.carry;
    const count = Math.floor(exact);
    this.carry = exact - count;

    const dispatch = this.customDispatch ?? this.taskDispatcher?.dispatch;
    if (!dispatch) return;
    // The moment the message "lands on the wire" is now, not when the handler runs.
    // If the main thread is busy, the time spent waiting in the queue therefore
    // shows up in the latency measurement; that's the honest measurement.
    const sentAt = now;
    for (let i = 0; i < count; i++) dispatch(() => this.emitOne(sentAt));
  }

  private emitOne(sentAt: number): void {
    if (!this.timer) return; // stopped in the meantime: don't deliver

    const productId =
      this.productIds[Math.floor(this.random() * this.productIds.length)];
    if (productId === undefined) return;
    const state = this.states.get(productId);
    if (!state) return;

    // Random walk: a small random step from the previous price.
    state.price *= 1 + (this.random() * 2 - 1) * MAX_STEP;
    state.volume24h += (this.random() * 1000) / state.price;

    const tick: Tick = {
      productId,
      price: state.price,
      open24h: state.open24h,
      changePct24h: changePct(state.price, state.open24h),
      volume24h: state.volume24h,
      exchangeTime: Date.now(),
      receivedAt: sentAt,
    };
    this.handlers.onTick(tick);
  }
}
