import { defineConfig } from "@playwright/test";

// e2e acceptance journeys (prompt 52, cases J1–J4) land in e2e/.
// axe-core is wired through @axe-core/playwright in prompt 56 (X-A11Y1).
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:3000",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
});
