// J2 — operator opens a review, sees the filled template for its
// rating, edits and saves; the stored text matches exactly (prompt 52;
// RD-F3-P). The production build must be running (`next start`). The
// first unanswered review is synthetic-001 (rating 5, fixture author
// "Synthetic Reviewer One"); the expected fill is derived from the
// synthetic fixture's approved rating-5 template plus the RD-01 rule
// (only approved variables are substituted), never from the code.
// Synthetic dev data only; X-NET1 asserted on every request.
import { expect, test, type Page } from "@playwright/test";

const OPERATOR_EMAIL = "operator@synthetic.test";
const OPERATOR_PASSWORD = process.env.SMOKE_PASSWORD ?? "";
const ORIGIN = "http://localhost:3000";

const EDITED_TEXT = "Synthetic e2e edit — exact match check. Café 名前 100%.";

const externalRequests: string[] = [];

function guardOrigin(page: Page): void {
  page.on("request", (request) => {
    let origin = "";
    try {
      origin = new URL(request.url()).origin;
    } catch {
      origin = request.url();
    }
    if (origin !== ORIGIN) externalRequests.push(request.url());
  });
}

async function login(page: Page): Promise<void> {
  await page.goto("/login");
  await page.fill("#email", OPERATOR_EMAIL);
  await page.fill("#password", OPERATOR_PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL(`${ORIGIN}/`, { timeout: 30000 });
}

test.afterEach(() => {
  expect(externalRequests, "X-NET1: no request may leave the app origin").toEqual([]);
  externalRequests.length = 0;
});

test("J2 operator fills the approved template, edits and saves — the stored text matches exactly (RD-F3-P)", async ({
  page,
}) => {
  test.skip(
    OPERATOR_PASSWORD === "",
    "SMOKE_PASSWORD not set — provision the dev operator (see .secrets/e2e.env)",
  );
  guardOrigin(page);
  await login(page);

  // Open the first unanswered review (the queue is spec-ordered; J1
  // proves the order, this journey relies on it).
  await page.getByRole("link", { name: "Open reply" }).first().click();
  await page.waitForURL(/\/review\//, { timeout: 20000 });
  const textarea = page.getByRole("textbox", { name: "Reply text" });

  // Fill from the approved template when no draft exists yet (a rerun
  // after J3 may already hold a draft — the edit assertions hold either
  // way, the template assertions only apply to a fresh fill). The fill
  // creates the draft server-side, so reload to see the editor.
  const fillBtn = page.getByRole("button", { name: "Fill from template" });
  if ((await fillBtn.count()) > 0) {
    await fillBtn.click();
    await expect(page.getByText("Draft filled from the approved template.")).toBeVisible({
      timeout: 20000,
    });
    await page.reload();
    await expect(textarea).toBeVisible({ timeout: 20000 });
    const filled = await textarea.inputValue();
    // No placeholder syntax survives; the fixture author label is
    // substituted exactly; the body prefix comes from the fixture.
    expect(filled).not.toContain("{{");
    expect(filled).toContain("Synthetic Reviewer One");
    expect(filled.startsWith("Thank you, Synthetic Reviewer One,")).toBe(true);
  }

  // Edit and save: the stored text is exact — never trimmed or
  // rewritten (RD-F3), unicode and markup included.
  await textarea.fill(EDITED_TEXT);
  await page.getByRole("button", { name: "Save edit" }).click();
  await expect(page.getByText(/^Reply saved as version \d+\.$/)).toBeVisible({
    timeout: 20000,
  });

  // Reload: what comes back from the database matches character for
  // character.
  await page.reload();
  await expect(textarea).toHaveValue(EDITED_TEXT, { timeout: 20000 });
});
