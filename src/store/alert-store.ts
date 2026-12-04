import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { AlertDirection, PriceAlert } from "@/lib/alerts/alerts";
import { safeLocalStorage } from "@/lib/safe-storage";

export interface AlertToast {
  /** Same as the alert's id: one toast per alert, it only fires once. */
  id: string;
}

interface AlertState {
  alerts: PriceAlert[];
  /** Also show a browser notification (only if the user granted permission). */
  browserNotify: boolean;
  /** On-page notices for alerts that just fired. Not saved: they belong to this visit. */
  toasts: AlertToast[];
  add(input: { productId: string; direction: AlertDirection; target: number; createdPrice: number }): void;
  remove(id: string): void;
  clearTriggered(): void;
  /** Marks alerts as fired and queues their toasts. */
  trigger(hits: ReadonlyArray<{ id: string; price: number }>, at: number): void;
  dismissToast(id: string): void;
  setBrowserNotify(on: boolean): void;
}

let seq = 0;

/**
 * Price alerts, saved in this browser only (same pattern as the trade store: skipHydration,
 * then `rehydrateAlertStore()` after mount, so the first render matches the server HTML).
 */
export const useAlertStore = create<AlertState>()(
  persist(
    (set, get) => ({
      alerts: [],
      browserNotify: false,
      toasts: [],
      add: (input) =>
        set({
          alerts: [
            { ...input, id: `${Date.now().toString(36)}-${(seq++).toString(36)}`, createdAt: Date.now(), triggered: null },
            ...get().alerts,
          ],
        }),
      remove: (id) =>
        set({ alerts: get().alerts.filter((a) => a.id !== id), toasts: get().toasts.filter((t) => t.id !== id) }),
      clearTriggered: () => set({ alerts: get().alerts.filter((a) => !a.triggered) }),
      trigger: (hits, at) => {
        if (hits.length === 0) return;
        const byId = new Map(hits.map((h) => [h.id, h.price]));
        const fired: AlertToast[] = [];
        const alerts = get().alerts.map((a) => {
          const price = byId.get(a.id);
          if (price === undefined || a.triggered) return a;
          fired.push({ id: a.id });
          return { ...a, triggered: { at, price } };
        });
        // Only alerts that fire now get a notice; an alert that already fired never shows twice.
        if (fired.length > 0) set({ alerts, toasts: [...get().toasts, ...fired] });
      },
      dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
      setBrowserNotify: (on) => set({ browserNotify: on }),
    }),
    {
      name: "tickstream-alerts",
      version: 1,
      storage: createJSONStorage(safeLocalStorage),
      partialize: (s) => ({ alerts: s.alerts, browserNotify: s.browserNotify }),
      skipHydration: true,
    },
  ),
);

export function rehydrateAlertStore(): void {
  try {
    void useAlertStore.persist.rehydrate();
  } catch {
    // keep the in-memory list
  }
}
