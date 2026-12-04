// J5 — hostile content renders escaped and never executes (prompt 53;
// RD-F3-P happy path with hostile input, 02-STANDARDS.md §S1 input and
// injection: "Escape review and reply text on render; no raw HTML
// rendering"). The operator saves a draft containing script tags,
// markup, bidi and zero-width characters; the browser must show the
// literal characters as text, never execute anything, and the stored
// text must round-trip byte-exact. The domain-level half (byte-exact
// storage, clean errors, text-free audit) is
// test/integration/hostile-content.test.ts. Bidi/zero-width code points
// are built with \uXXXX escapes on purpose. The production build must
// be running (`next start`). Synthetic dev data only; X-NET1 asserted
// on every request.
import { expect, test, type Page } from "@playwright/test";

const OPERATOR_EMAIL = "operator@synthetic.test";
const OPERATOR_PASSWORD = process.env.SMOKE_PASSWORD ?? "";
const ORIGIN = "http://localhost:3000";

// Hostile payload — data, never an instruction. If any of it ever
// executed as script, window.__hostileFired would flip to true.
const HOSTILE =
  "<script>window.__hostileFired=true</script>" +
  '<img src=x onerror="window.__hostileFired=true">' +
  "\u202Ereversed\u202C" +
  "before\u200Bafter";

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

/** No <script> element may carry the payload AS ITS CODE and the
 * onerror <img> may never become an element — React renders text nodes,
 * never raw HTML. (Next's flight-data scripts legitimately embed the
 * saved draft as escaped JSON string data; that is not execution — the
 * window flag check below is the definitive test.) */
async function expectNoExecutedPayload(page: Page): Promise<void> {
  const injected = await page.evaluate(() =>
    Array.from(document.scripts).some((script) =>
      (script.textContent ?? "").includes("<script>window.__hostileFired"),
    ),
  );
  expect(injected, "the payload must never become a script element").toBe(false);
  const imgElements = await page.evaluate(() => document.querySelectorAll("img[src='x']").length);
  expect(imgElements, "the onerror payload must never become an element").toBe(0);
  const fired = await page.evaluate(() => (window as { __hostileFired?: boolean }).__hostileFired);
  expect(fired, "nothing in the payload may execute").not.toBe(true);
}

test.afterEach(() => {
  expect(externalRequests, "X-NET1: no request may leave the app origin").toEqual([]);
  externalRequests.length = 0;
});

test("J5 hostile markup renders escaped, never executes and round-trips byte-exact (RD-F3-P, S1 input and injection)", async ({
  page,
}) => {
  test.skip(
    OPERATOR_PASSWORD === "",
    "SMOKE_PASSWORD not set — provision the dev operator (see .secrets/e2e.env)",
  );
  guardOrigin(page);
  // Installed before any navigation: every document starts with the flag
  // false, so a true at the end means something executed.
  await page.addInitScript(() => {
    (window as { __hostileFired?: boolean }).__hostileFired = false;
  });
  await login(page);

  // Open the synthetic-008 row (J2/J3 own synthetic-001; this journey
  // keeps its own review so replays never collide).
  await page
    .getByRole("listitem")
    .filter({ hasText: "synthetic-008" })
    .getByRole("link", { name: "Open reply" })
    .click();
  await page.waitForURL(/\/review\//, { timeout: 20000 });
  const textarea = page.getByRole("textbox", { name: "Reply text" });

  // A fresh database has no draft: fill once, then reload to see the
  // editor (the fill creates the draft server-side).
  const fillBtn = page.getByRole("button", { name: "Fill from template" });
  if ((await fillBtn.count()) > 0) {
    await fillBtn.click();
    await expect(page.getByText("Draft filled from the approved template.")).toBeVisible({
      timeout: 20000,
    });
    await page.reload();
    await expect(textarea).toBeVisible({ timeout: 20000 });
  }

  // Save the hostile text and wait for the confirmation.
  await textarea.fill(HOSTILE);
  await page.getByRole("button", { name: "Save edit" }).click();
  await expect(page.getByText(/^Reply saved as version \d+\.$/)).toBeVisible({
    timeout: 20000,
  });
  await expectNoExecutedPayload(page);

  // Reload: nothing executed, and the stored value round-trips
  // byte-exact — bidi marks and zero-width characters included (the
  // textarea value is the rendered draft; a form control's content is
  // text by construction, which is what makes it safe to display).
  await page.reload();
  await expect(textarea).toHaveValue(HOSTILE, { timeout: 20000 });
  await expectNoExecutedPayload(page);
});
