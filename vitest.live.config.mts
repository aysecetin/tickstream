import { defineConfig } from "vitest/config";

// Opt-in tests that talk to the real Coinbase feed. Kept out of `npm test` (no network there).
export default defineConfig({
  test: {
    include: ["scripts/live/**/*.live.test.ts"],
    testTimeout: 60_000,
    environment: "node",
  },
});
