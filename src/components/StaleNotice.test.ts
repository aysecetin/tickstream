import { describe, expect, it } from "vitest";
import { staleNoticeSeconds } from "./StaleNotice";

describe("staleNoticeSeconds", () => {
  it("no notice while live", () => {
    expect(staleNoticeSeconds(null, 10_000)).toBeNull();
  });

  it("no notice in the first 2 s (a quick drop/recover doesn't flash a banner)", () => {
    expect(staleNoticeSeconds(10_000, 0)).toBeNull(); // before the first timer tick
    expect(staleNoticeSeconds(10_000, 11_400)).toBeNull();
  });

  it("then shows the age in whole seconds", () => {
    expect(staleNoticeSeconds(10_000, 12_000)).toBe(2);
    expect(staleNoticeSeconds(10_000, 25_400)).toBe(15);
  });
});
