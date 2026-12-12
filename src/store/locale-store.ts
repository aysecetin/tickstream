import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { en, type Messages } from "@/lib/i18n/en";
import { tr } from "@/lib/i18n/tr";
import { safeLocalStorage } from "@/lib/safe-storage";

export type Locale = "en" | "tr";

const MESSAGES: Record<Locale, Messages> = { en, tr };

export const readLocale = (saved: unknown): Locale =>
  (saved as { locale?: unknown } | null | undefined)?.locale === "tr" ? "tr" : "en";

/** Interface language, kept in this browser. English until the saved choice loads after mount. */
export const useLocaleStore = create<{ locale: Locale; setLocale(locale: Locale): void }>()(
  persist((set) => ({ locale: "en", setLocale: (locale) => set({ locale }) }), {
    name: "tickstream-locale",
    version: 1,
    storage: createJSONStorage(safeLocalStorage),
    merge: (saved, current) => ({ ...current, locale: readLocale(saved) }),
    skipHydration: true,
  }),
);

export function rehydrateLocaleStore(): void {
  try {
    void useLocaleStore.persist.rehydrate();
  } catch {
    // storage blocked: the choice just isn't saved
  }
}

/** The texts of the chosen language. Re-renders only when the language changes. */
export const useT = (): Messages => MESSAGES[useLocaleStore((s) => s.locale)];

/** For code outside React (browser notifications). */
export const messages = (): Messages => MESSAGES[useLocaleStore.getState().locale];
