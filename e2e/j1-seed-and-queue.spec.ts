// J1 — operator logs in, loads the synthetic seed and works the
// unanswered-first queue (prompt 52; RD-F1-P, RD-F2-P). The journey
// reads like the user story; the production build must be running
// (`next start` — never `next dev`, whose React needs eval the repo CSP
// denies). Synthetic dev data only; X-NET1: every request is asserted
// to stay on the app origin. Expected order is derived from the
// synthetic fixture plus the approved ordering rule (unanswered first,
// oldest reviewedAt, equal timestamps by seedReviewId ascending —
// RD-03), never from the implementation.
import { expect, test, type Page } from "@playwright/test";

const OPERATOR_EMAIL = "operator@synthetic.test";
const OPERATOR_PASSWORD = process.env.SMOKE_PASSWORD ?? "";
const ORIGIN = "http://localhost:3000";

// Spec-derived queue order for the synthetic fixture (unanswered view):
// 007 is fixture-answered, so it is not in this view; 004/005/006 share
// the same reviewedAt and tie-break by seedReviewId ascending.
const UNANSWERED_ORDER = [
  "synthetic-001",
  "synthetic-002",
  "synthetic-003",
  "synthetic-004",
  "synthetic-005",
  "synthetic-006",
  "synthetic-008",
];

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

function queueIds(page: Page): Promise<string[]> {
  return page
    .getByRole("listitem")
    .allTextContents()
    .then((texts) => texts.map((text) => text.match(/synthetic-\d{3}/)?.[0] ?? text));
}

test.afterEach(() => {
  expect(externalRequests, "X-NET1: no request may leave the app origin").toEqual([]);
  externalRequests.length = 0;
});

test("J1 operator loads the synthetic seed and works the unanswered-first queue (RD-F1-P, RD-F2-P)", async ({
  page,
}) => {
  test.skip(
    OPERATOR_PASSWORD === "",
    "SMOKE_PASSWORD not set — provision the dev operator (see .secrets/e2e.env)",
  );
  guardOrigin(page);
  await login(page);

  // Load the approved synthetic seed. After the pre-suite reset
  // (scripts/reset-dev-db.ts) this is either the first load — 8
  // created — or a replay of an already-loaded fixture — 0 created, 8
  // unchanged (the a11y spec loads defensively and may run first; file
  // order decides which). Either announcement is the success shape;
  // the full count semantics are pinned at DB level by the rd-f1
  // integration suite, and the rejection path by J4's invalid-seed leg.
  await page.getByRole("button", { name: "Load seed" }).click();
  await expect
    .poll(() => page.getByText(/Seed loaded —/).textContent(), { timeout: 30000 })
    .toMatch(/^Seed loaded — \d+ created, \d+ updated, \d+ unchanged\.$/);
  const announcement = (await page.getByText(/Seed loaded —/).textContent()) ?? "";
  expect(announcement).toMatch(
    /8 created, 0 updated, 0 unchanged|0 created, 0 updated, 8 unchanged/,
  );

  // The source label states the data is synthetic — never live Google.
  await expect(page.getByText("Data source: synthetic.")).toBeVisible();
  await expect(page.getByText(/never live Google reviews/)).toBeVisible();

  // Unanswered-first queue in spec order, every row labelled Unanswered.
  await expect.poll(() => queueIds(page), { timeout: 20000 }).toEqual(UNANSWERED_ORDER);
  for (const text of await page.getByRole("listitem").allTextContents()) {
    expect(text).toContain("Unanswered");
  }

  // The full history view adds the fixture-answered review — last,
  // because answered never precedes unanswered (RD-03).
  await page.getByRole("link", { name: "All history" }).click();
  await expect
    .poll(() => queueIds(page), { timeout: 20000 })
    .toEqual([...UNANSWERED_ORDER, "synthetic-007"]);
  const last = (await page.getByRole("listitem").allTextContents()).at(-1) ?? "";
  expect(last).toContain("synthetic-007");
  expect(last).toContain("Answered");
});
