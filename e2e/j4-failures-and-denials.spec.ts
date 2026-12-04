// J4 — failure and denial paths (prompt 52): an invalid seed leaves
// the loaded list unchanged (UI side of RD-F1-F); a stale reply tab
// asks for a reload and the stored text is the other tab's (UI side of
// RD-F4-F); an anonymous visit to a protected route is redirected to
// the login page (X-SEC1). The production build must be running
// (`next start`). The invalid-seed leg temporarily replaces the
// synthetic fixture file — restored in a finally block, with a
// fail-fast guard if an interrupted run left it corrupted. Synthetic
// dev data only; X-NET1 asserted on every request, including the
// second tab and the anonymous context.
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const OPERATOR_EMAIL = "operator@synthetic.test";
const OPERATOR_PASSWORD = process.env.SMOKE_PASSWORD ?? "";
const ORIGIN = "http://localhost:3000";
const FIXTURE_PATH = path.resolve("fixtures/seed-reviews.synthetic.json");

const STALE_ALERT = "This draft changed since it loaded. Reload the reply and try again.";
const EDIT_TAB_A = "Synthetic e2e stale edit from tab A — must not be stored.";
const EDIT_TAB_B = "Synthetic e2e edit from tab B — the stored text.";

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

function queueIds(texts: string[]): string[] {
  return texts.map((text) => text.match(/synthetic-\d{3}/)?.[0] ?? text);
}

test.afterEach(() => {
  expect(externalRequests, "X-NET1: no request may leave the app origin").toEqual([]);
  externalRequests.length = 0;
});

test("J4 an invalid seed leaves the loaded list unchanged and announces the rejection (RD-F1-F)", async ({
  page,
}) => {
  test.skip(
    OPERATOR_PASSWORD === "",
    "SMOKE_PASSWORD not set — provision the dev operator (see .secrets/e2e.env)",
  );
  guardOrigin(page);

  // Fail fast if an interrupted earlier run left the fixture corrupted:
  // the restore hint is exact, so the repair is one command.
  let original: string;
  try {
    original = readFileSync(FIXTURE_PATH, "utf8");
    JSON.parse(original);
  } catch {
    throw new Error(
      "fixtures/seed-reviews.synthetic.json is not valid JSON — restore it with: git checkout -- fixtures/seed-reviews.synthetic.json",
    );
  }

  writeFileSync(FIXTURE_PATH, "{ this is not valid json");
  try {
    await login(page);
    // The loaded list is captured before the rejected load, so the
    // "unchanged" assertion is self-contained. The suite seeds the dev
    // database before the run (scripts/reset-dev-db.ts); poll past the
    // queue's loading state instead of reading once.
    await expect
      .poll(() => page.getByRole("listitem").count(), { timeout: 20000 })
      .toBeGreaterThan(0);
    const before = queueIds(await page.getByRole("listitem").allTextContents());
    expect(before.length, "the dev database should be seeded before the run").toBeGreaterThan(0);

    await page.getByRole("button", { name: "Load seed" }).click();
    // The rejection is announced; validation messages never echo the
    // file content (G12). Scoped to the queue's alert region — the
    // document also carries Next's route announcer as an alert.
    await expect(page.getByRole("main").getByRole("alert")).toContainText("Seed not loaded:", {
      timeout: 20000,
    });

    const after = queueIds(await page.getByRole("listitem").allTextContents());
    expect(after).toEqual(before);
  } finally {
    writeFileSync(FIXTURE_PATH, original);
    if (readFileSync(FIXTURE_PATH, "utf8") !== original) {
      throw new Error(
        "fixture restore failed — run: git checkout -- fixtures/seed-reviews.synthetic.json",
      );
    }
  }
});

test("J4 a stale reply tab asks for a reload and the stored text is the other tab's (RD-F4-F)", async ({
  page,
  context,
}) => {
  test.skip(
    OPERATOR_PASSWORD === "",
    "SMOKE_PASSWORD not set — provision the dev operator (see .secrets/e2e.env)",
  );
  guardOrigin(page);
  await login(page);

  // Tab A opens the first review and holds its loaded version.
  await page.getByRole("link", { name: "Open reply" }).first().click();
  await page.waitForURL(/\/review\//, { timeout: 20000 });
  const textareaA = page.getByRole("textbox", { name: "Reply text" });
  const fillBtn = page.getByRole("button", { name: "Fill from template" });
  if ((await fillBtn.count()) > 0) {
    await fillBtn.click();
    await expect(page.getByText("Draft filled from the approved template.")).toBeVisible({
      timeout: 20000,
    });
  }

  // Tab B (same session) opens the same review and saves an edit.
  const reviewUrl = page.url();
  const pageB: Page = await context.newPage();
  guardOrigin(pageB);
  await pageB.goto(reviewUrl);
  const textareaB = pageB.getByRole("textbox", { name: "Reply text" });
  await expect(textareaB).toBeVisible({ timeout: 20000 });
  await textareaB.fill(EDIT_TAB_B);
  await pageB.getByRole("button", { name: "Save edit" }).click();
  await expect(pageB.getByText(/^Reply saved as version \d+\.$/)).toBeVisible({
    timeout: 20000,
  });
  await pageB.close();

  // Tab A still holds the version it loaded: its save is refused with
  // the refresh prompt, and the stored text is tab B's — exact. The
  // alert is scoped to the editor region (Next's route announcer is a
  // second alert in the document).
  await textareaA.fill(EDIT_TAB_A);
  await page.getByRole("button", { name: "Save edit" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(STALE_ALERT, {
    timeout: 20000,
  });

  await page.reload();
  await expect(page.getByRole("textbox", { name: "Reply text" })).toHaveValue(EDIT_TAB_B, {
    timeout: 20000,
  });
});

test("J4 an anonymous visit to a protected route is redirected to the login page (X-SEC1)", async ({
  browser,
}) => {
  const anonContext: BrowserContext = await browser.newContext();
  const anonPage = await anonContext.newPage();
  guardOrigin(anonPage);

  await anonPage.goto("/");
  await anonPage.waitForURL(/\/login(\?.*)?$/, { timeout: 15000 });
  expect(anonPage.url()).toContain("/login");

  // Any non-login route redirects the same way — the proxy answers
  // before any route logic runs.
  await anonPage.goto("/review/synthetic-not-a-real-id");
  await anonPage.waitForURL(/\/login(\?.*)?$/, { timeout: 15000 });

  await anonContext.close();
});
