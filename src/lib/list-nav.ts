export type NavKey = "ArrowUp" | "ArrowDown" | "Home" | "End";

const NAV_KEYS: ReadonlySet<string> = new Set<NavKey>(["ArrowUp", "ArrowDown", "Home", "End"]);

export function isNavKey(key: string): key is NavKey {
  return NAV_KEYS.has(key);
}

/**
 * Which item does a navigation key move to? Pure, so it's testable without a DOM.
 * Doesn't wrap around (like most lists): ArrowDown on the last item stays put.
 *
 * @returns the target item, or null if the key doesn't move anywhere
 *          (already at the edge, or `current` isn't in the list).
 */
export function nextItem<T>(items: readonly T[], current: T, key: NavKey): T | null {
  const index = items.indexOf(current);
  if (index === -1 || items.length === 0) return null;

  let target: number;
  switch (key) {
    case "ArrowUp":
      target = index - 1;
      break;
    case "ArrowDown":
      target = index + 1;
      break;
    case "Home":
      target = 0;
      break;
    case "End":
      target = items.length - 1;
      break;
  }

  if (target === index || target < 0 || target >= items.length) return null;
  return items[target] ?? null;
}
