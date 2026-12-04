// axe accessibility checks (prompt 38; X-A11Y1 — full evidence is
// gathered in prompt 56). Each screen is scanned with axe-core through
// @axe-core/playwright (both pinned in _state/PLAN.md): login, queue,
// detail, reply editor, and the posted confirm/unpost dialogs. The dev
// server must be running (npm run dev) with the operator provisioned.
import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const OPERATOR_EMAIL = "operator@synthetic.test";
const OPERATOR_PASSWORD = process.env.SMOKE_PASSWORD ?? "";

async function login(page: import("@playwright/test").Page): Promise<void> {
  await page.goto("/login");
  await page.fill("#email", OPERATOR_EMAIL);
  await page.fill("#password", OPERATOR_PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL("/", { timeout: 30000 });
}

async function expectNoViolations(
  page: import("@playwright/test").Page,
  name: string,
): Promise<void> {
  const results = await new AxeBuilder({ page }).analyze();
  const summary = results.violations.map((v) => `${v.id}: ${v.help}`);
  expect(summary, `axe violations on ${name}`).toEqual([]);
}

test("login page has no axe violations", async ({ page }) => {
  await page.goto("/login");
  await expectNoViolations(page, "login");
});

test("queue, detail and posted dialogs have no axe violations", async ({ page }) => {
  test.skip(OPERATOR_PASSWORD === "", "SMOKE_PASSWORD not set — provision the dev operator");
  await login(page);
  // Load defensively: the seed load is idempotent (an already-loaded
  // fixture reports unchanged), so the scan always runs against a
  // populated, hydrated queue.
  await page.getByRole("button", { name: "Load seed" }).click();
  await page
    .getByText(/Seed loaded —/)
    .waitFor({ timeout: 30000 })
    .catch(() => {
      /* a replay may already have loaded; the row check below decides */
    });
  await page.getByRole("link", { name: "Open reply" }).first().waitFor({ timeout: 30000 });
  await expectNoViolations(page, "queue");

  // Detail + editor (the first row always has a draft after F3 smokes,
  // but fill defensively so the editor state is deterministic).
  await page.getByRole("link", { name: "Open reply" }).first().click();
  await page.waitForURL(/\/review\//, { timeout: 20000 });
  await page.locator("h1").waitFor({ timeout: 20000 });
  const fillBtn = page.getByRole("button", { name: "Fill from template" });
  if ((await fillBtn.count()) > 0) {
    await fillBtn.click();
    // The fill creates the draft server-side; poll for the editor
    // instead of waiting once (the re-render can lag the click — a
    // one-shot waitFor would race it).
    await expect
      .poll(() => page.getByRole("textbox", { name: "Reply text" }).count(), {
        timeout: 20000,
      })
      .toBeGreaterThan(0);
  }
  await expectNoViolations(page, "detail/editor");

  // Posted confirm dialog.
  const markBtn = page.getByRole("button", { name: "Mark as posted" });
  if ((await markBtn.count()) > 0) {
    await markBtn.click();
    await page
      .getByText("I confirm that I posted this reply outside the app myself.")
      .waitFor({ timeout: 10000 });
    await expectNoViolations(page, "confirm dialog");
    // Close it again (focus returns to a sensible place).
    await page.getByRole("button", { name: "Cancel" }).first().click();
  }

  // Posted unpost dialog (only present while a mark is active).
  const reverseBtn = page.getByRole("button", { name: "Reverse posted mark" });
  if ((await reverseBtn.count()) > 0) {
    await reverseBtn.first().click();
    await page.getByRole("textbox", { name: /Reason for unposting/ }).waitFor({ timeout: 10000 });
    await expectNoViolations(page, "unpost dialog");
  }
});
