export interface BackoffOptions {
  /** Ceiling for the first attempt (ms). */
  baseMs?: number;
  /** Upper bound for the wait; growth stops here (ms). */
  maxMs?: number;
  /** Multiplier per attempt. */
  factor?: number;
  /** Injectable in tests: returns a number in [0, 1). */
  random?: () => number;
}

export const DEFAULT_BACKOFF = { baseMs: 500, maxMs: 30_000, factor: 2 } as const;

/**
 * Exponential backoff + "equal jitter".
 *
 *   ceiling = min(maxMs, baseMs × factor^attempt)     → 500, 1000, 2000, 4000 … 30000
 *   delay   = ceiling/2 + random × ceiling/2         → a random point in [ceiling/2, ceiling)
 *
 * Why jitter? When the server comes back from an outage, thousands of clients would
 * otherwise reconnect at the same instant ("thundering herd"). Spreading the waits
 * smooths out that spike.
 * Why "equal" and not "full" jitter? Full jitter (0..ceiling) can pick ~0 ms and retry
 * immediately; equal jitter guarantees at least half the ceiling, so the wait keeps growing.
 *
 * @param attempt 0 = first retry after the drop
 */
export function computeBackoff(attempt: number, options: BackoffOptions = {}): number {
  const baseMs = options.baseMs ?? DEFAULT_BACKOFF.baseMs;
  const maxMs = options.maxMs ?? DEFAULT_BACKOFF.maxMs;
  const factor = options.factor ?? DEFAULT_BACKOFF.factor;
  const random = options.random ?? Math.random;

  const safeAttempt = Math.max(0, Math.floor(attempt));
  // factor^attempt can overflow to Infinity for large attempts; min() clamps it to maxMs.
  const ceiling = Math.min(maxMs, baseMs * factor ** safeAttempt);
  const half = ceiling / 2;
  return Math.round(half + random() * half);
}
