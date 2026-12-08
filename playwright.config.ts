import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests run against a production build (`next build` + `next start`), as the Next.js
 * docs recommend, with Coinbase replaced by a local fake (e2e/fake-coinbase.ts).
 *
 * Locally: `npm run test:e2e` builds and starts the server on port 3100, or reuses one already
 * running there. In CI the workflow builds first, so `next start` is enough.
 */
const PORT = 3100;
const baseURL = `http://localhost:${PORT}`;
const CI = !!process.env.CI;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  reporter: CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "flows",
      testIgnore: /perf\.spec\.ts/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      // Timing-sensitive: runs alone, after the flows, so parallel tests don't steal CPU from it.
      name: "perf",
      testMatch: /perf\.spec\.ts/,
      dependencies: ["flows"],
      fullyParallel: false,
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: CI ? `npx next start -p ${PORT}` : `npm run build && npx next start -p ${PORT}`,
    url: baseURL,
    reuseExistingServer: !CI,
    timeout: 240_000,
  },
});
