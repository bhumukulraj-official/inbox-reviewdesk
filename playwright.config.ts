import { defineConfig } from "@playwright/test";

// e2e acceptance journeys (prompt 52, cases J1–J4) land in e2e/.
// axe-core is wired through @axe-core/playwright in prompt 56 (X-A11Y1).
export default defineConfig({
  testDir: "./e2e",
  // The journeys (prompt 52) share one synthetic dev database — seed
  // data, drafts and posted marks accumulate across J1→J4 — so the suite
  // runs serially in file order and stays deterministic. Delegated
  // decision recorded in ai-prompts/_state/PROGRESS.md.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    // localhost — the app's canonical APP_ORIGIN (the CSRF guard on
    // server actions rejects any other origin, X-SEC3).
    baseURL: "http://localhost:3000",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
});
