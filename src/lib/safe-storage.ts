import type { StateStorage } from "zustand/middleware";

const noStorage: StateStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };

/**
 * localStorage when it's there and usable; otherwise an in-memory no-op, so persisted stores
 * keep working (just unsaved) in tests, on the server and with blocked site data.
 */
export function safeLocalStorage(): StateStorage {
  try {
    if (typeof window !== "undefined" && window.localStorage) return window.localStorage;
  } catch {
    // reading window.localStorage itself throws when site data is blocked
  }
  return noStorage;
}
