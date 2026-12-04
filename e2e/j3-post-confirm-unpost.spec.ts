// J3 — operator confirms the posted mark (stating they posted outside
// the app themselves) and reverses it with a reason (prompt 52;
// RD-F4-P). Copy discipline is asserted as behaviour: the panel says
// "marked as posted" / "marked as unposted" and states ReviewDesk did
// not post anything and is not connected to Google — never "published"
// or "sent to Google" claims (RD-04, ADR-004). The production build
// must be running (`next start`). Synthetic dev data only; X-NET1
// asserted on every request.
import { expect, test, type Page } from "@playwright/test";

const OPERATOR_EMAIL = "operator@synthetic.test";
const OPERATOR_PASSWORD = process.env.SMOKE_PASSWORD ?? "";
const ORIGIN = "http://localhost:3000";

const REVERSAL_REASON = "Synthetic e2e reversal reason — posted to the wrong thread.";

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

test("J3 operator confirms the posted mark and reverses it with a reason (RD-F4-P)", async ({
  page,
}) => {
  test.skip(
    OPERATOR_PASSWORD === "",
    "SMOKE_PASSWORD not set — provision the dev operator (see .secrets/e2e.env)",
  );
  guardOrigin(page);
  await login(page);

  // Open the first review and make sure a draft exists to mark. The
  // fill creates the draft server-side; reload so the posted panel
  // renders against it.
  await page.getByRole("link", { name: "Open reply" }).first().click();
  await page.waitForURL(/\/review\//, { timeout: 20000 });
  const fillBtn = page.getByRole("button", { name: "Fill from template" });
  if ((await fillBtn.count()) > 0) {
    await fillBtn.click();
    await expect(page.getByText("Draft filled from the approved template.")).toBeVisible({
      timeout: 20000,
    });
    await page.reload();
  }

  const postedRegion = page.getByRole("region", { name: "Posted mark" });
  await expect(postedRegion).toBeVisible();
  // Fresh database: no mark yet. A rerun finds the previous round-trip's
  // reversed state — both are legitimate pre-states; the post-action
  // assertions below are what prove the journey.
  const preState = (await postedRegion.textContent()) ?? "";
  expect(preState).toMatch(
    /no posted mark yet\.|marked as unposted \(a previous posted mark was reversed\)\./,
  );

  // The ledger is append-only: a rerun finds earlier rows, so the
  // round-trip assertion is relative to the count before this journey.
  const history = page.getByRole("list", { name: "Posted mark history" });
  const historyCountBefore = await history.getByRole("listitem").count();

  // Confirm step: the operator states they posted outside the app.
  await page.getByRole("button", { name: "Mark as posted" }).click();
  await expect(
    page.getByText(/I confirm that I posted this reply outside the app myself/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Confirm posted" }).click();
  await expect(page.getByText("Marked as posted.", { exact: true })).toBeVisible({
    timeout: 20000,
  });

  // The posted state is plain text with the no-publication statement,
  // the editor locks, and the history grows by one posted row.
  await expect(postedRegion).toContainText("marked as posted");
  await expect(postedRegion).toContainText("did not post it and is not connected to Google");
  await expect(page.getByText(/editing is locked until the operator unposts/)).toBeVisible();
  await expect(history).toContainText("Marked as posted");

  // Reverse step: a reason is required; the posted row is never edited.
  await page.getByRole("button", { name: "Reverse posted mark" }).click();
  await page.getByRole("textbox", { name: /Reason for unposting/ }).fill(REVERSAL_REASON);
  await page.getByRole("button", { name: "Reverse posted mark" }).click();
  await expect(page.getByText("Marked as unposted.", { exact: true })).toBeVisible({
    timeout: 20000,
  });

  await expect(postedRegion).toContainText(
    "marked as unposted (a previous posted mark was reversed).",
  );
  await expect(history).toContainText("Marked as unposted");
  await expect(history).toContainText("reason on file");
  // Both new rows survive: the ledger is append-only evidence.
  await expect(history.getByRole("listitem")).toHaveCount(historyCountBefore + 2);
});
