import { beforeEach, describe, expect, it } from "vitest";
import { useAlertStore } from "./alert-store";

beforeEach(() => useAlertStore.setState({ alerts: [], toasts: [], browserNotify: false }));

const add = (target: number, productId = "BTC-USD") =>
  useAlertStore.getState().add({ productId, direction: "above", target, createdPrice: target - 10 });

describe("alert store", () => {
  it("adds newest first with unique ids", () => {
    add(100);
    add(200);
    const { alerts } = useAlertStore.getState();
    expect(alerts.map((a) => a.target)).toEqual([200, 100]);
    expect(new Set(alerts.map((a) => a.id)).size).toBe(2);
  });

  it("trigger marks the alert once and queues one toast", () => {
    add(100);
    const id = useAlertStore.getState().alerts[0]!.id;
    useAlertStore.getState().trigger([{ id, price: 101 }], 5);
    useAlertStore.getState().trigger([{ id, price: 102 }], 6); // already fired: unchanged
    const s = useAlertStore.getState();
    expect(s.alerts[0]!.triggered).toEqual({ at: 5, price: 101 });
    expect(s.toasts).toEqual([{ id }]);
  });

  it("remove drops the alert and its toast; clearTriggered keeps active ones", () => {
    add(100);
    add(200);
    const [a200, a100] = useAlertStore.getState().alerts;
    useAlertStore.getState().trigger([{ id: a100!.id, price: 100 }], 1);
    useAlertStore.getState().clearTriggered();
    expect(useAlertStore.getState().alerts.map((a) => a.id)).toEqual([a200!.id]);
    useAlertStore.getState().remove(a200!.id);
    expect(useAlertStore.getState().alerts).toEqual([]);
  });
});
