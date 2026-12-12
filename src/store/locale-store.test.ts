import { describe, expect, it } from "vitest";
import { messages, readLocale, useLocaleStore } from "./locale-store";

describe("locale store", () => {
  it("reads only a known language from saved data", () => {
    expect(readLocale({ locale: "tr" })).toBe("tr");
    expect(readLocale({ locale: "de" })).toBe("en");
    expect(readLocale(null)).toBe("en");
  });

  it("switches the texts", () => {
    expect(messages().common.buy).toBe("Buy");
    useLocaleStore.getState().setLocale("tr");
    expect(messages().common.buy).toBe("Al");
    useLocaleStore.getState().setLocale("en");
  });
});
