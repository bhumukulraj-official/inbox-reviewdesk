// Hostile content (prompt 53; RD-F1-F / RD-F3-F / RD-F4-F failure sides,
// 02-STANDARDS.md §S1 input and injection, §S3 sensitive text): review
// and reply data carrying markup, script tags, bidi and zero-width
// characters, SQL-looking text and oversize lengths. The rules from the
// docs: validate with allow-list schemas and hard length limits;
// parameterised queries only; store what is accepted byte-exact; error
// envelopes never carry stack traces or echoed content; the audit trail
// never holds text. Bidi/zero-width code points are built with \uXXXX
// escapes — the invisible-chars CI guard scans raw diff bytes, and the
// point of these tests is the characters' behaviour, not their presence
// in source. Synthetic data only; real database; no production code
// changed. The browser-side "renders escaped and never executes"
// journey is e2e/j5-hostile-content.spec.ts.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { z } from "zod";

import type { Actor } from "@/domain/auth/can";
import { createFillDraft, saveReplyEdit } from "@/domain/reply/draft";
import { markPosted, readPostedHistory, unpost } from "@/domain/posted/marks";
import { importSeed } from "@/domain/seed/import";
import { listReviews } from "@/domain/seed/list";
import { PrismaClient } from "@/generated/prisma/client";

import { testClient, truncateAll } from "./helpers/db";

// Hostile payloads — every one is data, never an instruction.
const SCRIPT = '<script>alert("hostile")</script><img src=x onerror=alert(1)>';
const MARKUP = "<b onmouseover=alert(2)>bold</b> &amp; <iframe src=javascript:alert(3)>";
const BIDI = "\u202Ereversed\u202C"; // RLO ... PDF
const ZW = "before\u200Bafter\u200D\u2066end"; // ZWSP, ZWJ, LRI
const SQL = "'; DROP TABLE \"review\"; -- 1' OR '1'='1";
const HOSTILE_LABEL = `${SCRIPT}${BIDI}${ZW}Sentinel Malicious Label`;
const HOSTILE_TEXT = `${MARKUP}${SQL}${BIDI}`;
const LONG_OK = "x".repeat(4000); // the hard bound — accepted
const LONG_BAD = "x".repeat(4001); // one over — rejected without echoing
const TEMPLATE_BODY = "Hello {{authorLabel}}! Thanks for the {{businessName}} review.";

let prisma: PrismaClient;
let businessId: string;
let operator: Extract<Actor, { kind: "operator" }>;
let hostileReviewId: string;
let templateId: string;

beforeAll(() => {
  prisma = testClient();
});

beforeEach(async () => {
  await truncateAll(prisma);
  const business = await prisma.business.create({
    data: { id: randomUUID(), name: "Synthetic Hostile Business" },
  });
  businessId = business.id;
  operator = { kind: "operator", actorId: randomUUID(), businessId };
  const template = await prisma.replyTemplate.create({
    data: {
      id: randomUUID(),
      businessId,
      rating: 4,
      version: 1,
      body: TEMPLATE_BODY,
      variables: ["authorLabel", "businessName"],
      approvedBy: "Synthetic Hostile Approver",
    },
  });
  templateId = template.id;
  const review = await prisma.review.create({
    data: {
      id: randomUUID(),
      businessId,
      seedReviewId: "hostile-001",
      seedVersion: 1,
      sourceLabel: "synthetic",
      locationLabel: "Synthetic Hostile Location",
      rating: 4,
      authorLabel: HOSTILE_LABEL,
      text: HOSTILE_TEXT,
      reviewedAt: new Date("2026-11-01T09:00:00Z"),
    },
  });
  hostileReviewId = review.id;
});

afterAll(async () => {
  await prisma.$disconnect();
});

/** §S1: generic errors — no stack traces, no echoed hostile content. */
function expectCleanError(error: unknown, ...forbidden: readonly string[]): void {
  const serialized = JSON.stringify(
    error instanceof Error ? { ...error, message: error.message } : error,
  );
  expect(serialized).not.toMatch(/\n\s+at\s|\bError:|\.ts:\d+/);
  for (const value of forbidden) {
    expect(serialized).not.toContain(value);
  }
  expect(serialized).not.toContain(LONG_BAD.slice(0, 64));
}

describe("hostile content at the data layer (RD-F3-F, §S1, §S3)", () => {
  it("hostile review text and author label are stored and read back byte-identical (RD-F3-F)", async () => {
    const rows = await listReviews(prisma, operator);
    expect(rows).toHaveLength(1);
    expect(rows[0].authorLabel).toBe(HOSTILE_LABEL);
    expect(rows[0].text).toBe(HOSTILE_TEXT);
  });

  it("bidi and zero-width code points round-trip without reordering or normalisation (§S1)", async () => {
    const rows = await listReviews(prisma, operator);
    // Code-point equality: neither the bidi marks nor the zero-width
    // characters were stripped, reordered or folded away.
    expect(Array.from(rows[0].authorLabel)).toEqual(Array.from(HOSTILE_LABEL));
    expect(rows[0].authorLabel).toContain("\u202E");
    expect(rows[0].authorLabel).toContain("\u200B");
  });

  it("a hostile author label substituted into a filled draft is stored byte-identical, placeholders gone (RD-F3-P)", async () => {
    const filled = await createFillDraft(prisma, operator, hostileReviewId);
    expect(filled.draft.text).not.toContain("{{");
    expect(filled.draft.text).toContain(HOSTILE_LABEL);
    expect(filled.draft.text).toBe(
      `Hello ${HOSTILE_LABEL}! Thanks for the Synthetic Hostile Business review.`,
    );
    // The SQL-looking label is data: every table still reads back.
    await expect(prisma.review.count()).resolves.toBe(1);
    await expect(prisma.replyDraft.count()).resolves.toBe(1);
  });

  it("hostile edit text is stored byte-identical — markup, script tags, bidi and zero-width included (RD-F3-F)", async () => {
    const filled = await createFillDraft(prisma, operator, hostileReviewId);
    const hostileEdit = `${SCRIPT}${MARKUP}${BIDI}${ZW}${SQL}`;
    const saved = await saveReplyEdit(prisma, operator, filled.draft.id, 1, hostileEdit);
    expect(saved.text).toBe(hostileEdit);
    const stored = await prisma.replyDraft.findUniqueOrThrow({ where: { id: saved.id } });
    expect(stored.text).toBe(hostileEdit);
    expect(Array.from(stored.text)).toEqual(Array.from(hostileEdit));
  });

  it("an oversize edit is rejected as a validation error — the message echoes none of the content and no partial version is written (RD-F3-F, §S1)", async () => {
    const filled = await createFillDraft(prisma, operator, hostileReviewId);
    const error = await saveReplyEdit(prisma, operator, filled.draft.id, 1, LONG_BAD).catch(
      (caught: unknown) => caught,
    );
    // The domain throws the zod validation error; the route layer maps it
    // to the 422 validation_failed envelope whose details carry path/
    // code/message but never received values — pinned by the
    // errors-http unit test "422 details carry zod path/code/message but
    // never received values".
    expect(error).toBeInstanceOf(z.ZodError);
    const message = (error as Error).message;
    expect(message).not.toContain(LONG_BAD.slice(0, 64));
    expect(message).not.toMatch(/\n\s+at\s|\bError:|\.ts:\d+/);
    // No partial version: still exactly one draft row.
    await expect(prisma.replyDraft.count()).resolves.toBe(1);
  });

  it("an edit at the 4000-character bound is accepted and stored byte-identical (RD-05, §S1)", async () => {
    const filled = await createFillDraft(prisma, operator, hostileReviewId);
    const saved = await saveReplyEdit(prisma, operator, filled.draft.id, 1, LONG_OK);
    expect(saved.text).toHaveLength(4000);
    expect(saved.text).toBe(LONG_OK);
  });

  it("hostile posted reference and unpost reason are stored bounded and byte-identical; the audit trail stays text-free (RD-F4-P/F, X-AUD1)", async () => {
    const filled = await createFillDraft(prisma, operator, hostileReviewId);
    const reference = `${SCRIPT}${ZW}Sentinel Reference`;
    const reason = `${BIDI}${SQL} Sentinel Reason`;
    const posted = await markPosted(prisma, operator, filled.draft.id, 1, {
      confirmed: true,
      externalReference: reference,
    });
    expect(posted.externalReference).toBe(reference);
    const reversed = await unpost(prisma, operator, filled.draft.id, 1, posted.id, reason);
    expect(reversed.reason).toBe(reason);

    // The evidence trail keeps the values; the audit ledger never holds
    // them (closed shape, G12) and no log-shaped field carries text.
    const history = await readPostedHistory(prisma, operator, hostileReviewId);
    expect(history).toHaveLength(2);
    const auditRows = await prisma.auditEntry.findMany({ where: { businessId } });
    expect(auditRows.length).toBeGreaterThan(0);
    for (const row of auditRows) {
      const serialized = JSON.stringify(row);
      for (const hostile of [SCRIPT, MARKUP, BIDI, ZW, SQL, reference, reason]) {
        expect(serialized).not.toContain(hostile);
      }
      expect(serialized).not.toContain(HOSTILE_LABEL);
      expect(serialized).not.toContain(HOSTILE_TEXT);
    }
  });

  it("SQL-looking text is data, not commands — every table still reads back intact (§S1 parameterised queries)", async () => {
    // The hostile strings from the earlier rows are already stored; the
    // tables must all still answer, and the literal text must survive.
    await expect(prisma.$queryRaw<Array<{ exists: boolean }>>`
      SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'review') AS exists
    `).resolves.toEqual([{ exists: true }]);
    const rows = await listReviews(prisma, operator);
    expect(rows[0].text).toBe(HOSTILE_TEXT);
    expect(rows[0].text).toContain("DROP TABLE");
  });

  it("a malformed fixture with hostile values is rejected — the error carries no fixture content (RD-F1-F, G12)", async () => {
    const maliciousLabel = "SENTINEL-MALICIOUS-LABEL";
    const badFixture = {
      label: "synthetic",
      seedVersion: 1,
      business: { name: "Synthetic Hostile Business" },
      location: "Synthetic Hostile Location",
      templates: [],
      reviews: [
        {
          seedReviewId: "hostile-bad-001",
          rating: 99, // out of the 1..5 range
          authorLabel: maliciousLabel,
          text: SCRIPT,
          reviewedAt: "2026-11-01T09:00:00Z",
          status: "unanswered",
          sourceLabel: "synthetic",
          locationLabel: "Synthetic Hostile Location",
        },
      ],
    };
    let caught: unknown;
    await importSeed(prisma, operator, badFixture, { maxReviews: 500 }).then(
      () => {
        caught = null;
      },
      (error) => {
        caught = error;
      },
    );
    expect(caught).not.toBeNull();
    expectCleanError(caught, maliciousLabel, SCRIPT);
    // Nothing written: the one review from beforeEach is still the only row.
    await expect(prisma.review.count()).resolves.toBe(1);
    // The approved template from beforeEach is untouched.
    await expect(
      prisma.replyTemplate.findUniqueOrThrow({ where: { id: templateId } }),
    ).resolves.toMatchObject({
      status: "approved",
    });
  });
});
