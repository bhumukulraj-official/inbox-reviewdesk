// Integration gap tests for the posted-mark module (prompt 51; RD-F4-F).
// The F4 suite proves confirm, reversal, the transition chain, stale
// expectedVersion and the denial matrix; these tests cover the two
// stale-state branches the coverage report flagged: an unpost that
// targets an older draft version after an edit (409 stale), and a
// reversal that targets an already-superseded posted row (409
// not_posted). Append-only evidence is asserted untouched in both.
// Real PostgreSQL, truncated per test; synthetic data only; the clock
// and IDs are injected.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { Actor } from "@/domain/auth/can";
import { createFillDraft, saveReplyEdit } from "@/domain/reply/draft";
import { markPosted, unpost } from "@/domain/posted/marks";
import { PrismaClient } from "@/generated/prisma/client";

import { testClient, truncateAll } from "./helpers/db";

const T1 = new Date("2026-11-10T09:00:00Z");
const T2 = new Date("2026-11-11T09:00:00Z");
const T3 = new Date("2026-11-12T09:00:00Z");

let prisma: PrismaClient;
let businessA: string;
let reviewId: string;
let operatorA: Extract<Actor, { kind: "operator" }>;

beforeAll(() => {
  prisma = testClient();
});

beforeEach(async () => {
  await truncateAll(prisma);
  const business = await prisma.business.create({
    data: { id: randomUUID(), name: "Synthetic Marks-Gaps Business" },
  });
  businessA = business.id;
  operatorA = { kind: "operator", actorId: randomUUID(), businessId: businessA };
  const review = await prisma.review.create({
    data: {
      id: randomUUID(),
      businessId: businessA,
      seedReviewId: "marks-gaps-001",
      seedVersion: 1,
      sourceLabel: "synthetic",
      locationLabel: "Synthetic Marks-Gaps Location",
      rating: 2,
      authorLabel: "Synthetic Marks-Gaps Author",
      text: "Synthetic review text for the mark gap tests.",
      reviewedAt: T1,
    },
  });
  reviewId = review.id;
  await prisma.replyTemplate.create({
    data: {
      id: randomUUID(),
      businessId: businessA,
      rating: 2,
      version: 1,
      body: "Hello {{authorLabel}} — synthetic body.",
      variables: ["authorLabel"],
      approvedBy: "synthetic-fixture",
    },
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function fillDraft(): Promise<string> {
  const filled = await createFillDraft(prisma, operatorA, reviewId);
  return filled.draft.id;
}

describe("stale posted-mark states (RD-F4-F)", () => {
  it("refuses to unpost an older draft version after an edit and leaves the marks untouched", async () => {
    const draftId = await fillDraft();
    const posted = await markPosted(
      prisma,
      operatorA,
      draftId,
      1,
      { confirmed: true, postedAt: T1 },
      { now: () => T1 },
    );
    await unpost(prisma, operatorA, draftId, 1, posted.id, "Synthetic first reason.", {
      now: () => T2,
    });
    // The operator edits after the reversal — version 2 exists now.
    const v2 = await saveReplyEdit(prisma, operatorA, draftId, 1, "Synthetic edited reply.");
    expect(v2.version).toBe(2);

    // A stale client tries to reverse the old draft version with the old
    // mark id: 409, and the append-only history keeps exactly its two rows.
    await expect(
      unpost(prisma, operatorA, draftId, 1, posted.id, "Synthetic stale attempt.", {
        now: () => T3,
      }),
    ).rejects.toMatchObject({ status: 409, code: "stale_version" });
    expect(await prisma.postedMark.count({ where: { replyDraftId: draftId } })).toBe(2);
  });

  it("refuses to reverse an already-superseded posted row and appends nothing", async () => {
    const draftId = await fillDraft();
    const posted = await markPosted(
      prisma,
      operatorA,
      draftId,
      1,
      { confirmed: true, postedAt: T1 },
      { now: () => T1 },
    );
    await unpost(prisma, operatorA, draftId, 1, posted.id, "Synthetic first reason.", {
      now: () => T2,
    });

    // The latest mark is the unposted row; the operator names the old
    // posted row: the exact row they saw exists, but it is not active —
    // 409 not_posted, no third row, evidence intact.
    await expect(
      unpost(prisma, operatorA, draftId, 1, posted.id, "Synthetic second reversal.", {
        now: () => T3,
      }),
    ).rejects.toMatchObject({ status: 409, code: "not_posted" });
    const marks = await prisma.postedMark.findMany({
      where: { replyDraftId: draftId },
      orderBy: { createdAt: "asc" },
    });
    expect(marks).toHaveLength(2);
    expect(marks[0]?.status).toBe("posted");
    expect(marks[1]?.status).toBe("unposted");
  });
});
