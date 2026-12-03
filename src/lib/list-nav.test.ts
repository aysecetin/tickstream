import { describe, expect, it } from "vitest";
import { isNavKey, nextItem } from "./list-nav";

const items = ["A", "B", "C", "D"] as const;

describe("nextItem", () => {
  it("moves up and down by one", () => {
    expect(nextItem(items, "B", "ArrowDown")).toBe("C");
    expect(nextItem(items, "B", "ArrowUp")).toBe("A");
  });

  it("jumps to the ends with Home / End", () => {
    expect(nextItem(items, "C", "Home")).toBe("A");
    expect(nextItem(items, "B", "End")).toBe("D");
  });

  it("doesn't wrap around at the edges", () => {
    expect(nextItem(items, "A", "ArrowUp")).toBeNull();
    expect(nextItem(items, "D", "ArrowDown")).toBeNull();
  });

  it("returns null when already at the target (Home on the first item)", () => {
    expect(nextItem(items, "A", "Home")).toBeNull();
    expect(nextItem(items, "D", "End")).toBeNull();
  });

  it("returns null for an unknown current item or an empty list", () => {
    expect(nextItem(items, "Z" as never, "ArrowDown")).toBeNull();
    expect(nextItem([], "A", "ArrowDown")).toBeNull();
  });
});

describe("isNavKey", () => {
  it("accepts only navigation keys", () => {
    expect(isNavKey("ArrowDown")).toBe(true);
    expect(isNavKey("End")).toBe(true);
    expect(isNavKey("Enter")).toBe(false);
    expect(isNavKey("ArrowLeft")).toBe(false);
  });
});
