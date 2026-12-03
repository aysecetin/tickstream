import { describe, expect, it } from "vitest";
import { computeBackoff } from "./backoff";

const MIN = () => 0; // random → 0: lower bound (ceiling / 2)
const MAX = () => 0.999999; // random → ~1: upper bound (~ceiling)

describe("computeBackoff", () => {
  it("ceiling doubles each attempt: 500, 1000, 2000, 4000 …", () => {
    const uppers = [0, 1, 2, 3].map((a) => computeBackoff(a, { random: MAX }));
    expect(uppers).toEqual([500, 1000, 2000, 4000]);
  });

  it("equal jitter: delay is in [ceiling/2, ceiling]", () => {
    expect(computeBackoff(2, { random: MIN })).toBe(1000);
    expect(computeBackoff(2, { random: MAX })).toBe(2000);
    for (let i = 0; i < 200; i++) {
      const d = computeBackoff(3);
      expect(d).toBeGreaterThanOrEqual(2000);
      expect(d).toBeLessThanOrEqual(4000);
    }
  });

  it("stops at maxMs (30 s) and doesn't overflow on huge attempts", () => {
    expect(computeBackoff(10, { random: MAX })).toBe(30_000);
    expect(computeBackoff(10_000, { random: MAX })).toBe(30_000);
    expect(computeBackoff(10_000, { random: MIN })).toBe(15_000);
  });

  it("jitter spreads clients out: 100 clients don't pick the same wait", () => {
    const delays = new Set(Array.from({ length: 100 }, () => computeBackoff(4)));
    expect(delays.size).toBeGreaterThan(50);
  });

  it("treats negative/fractional attempts safely", () => {
    expect(computeBackoff(-3, { random: MAX })).toBe(500);
    expect(computeBackoff(1.7, { random: MAX })).toBe(1000);
  });

  it("honors custom parameters", () => {
    expect(computeBackoff(2, { baseMs: 100, factor: 3, maxMs: 10_000, random: MAX })).toBe(900);
  });
});
