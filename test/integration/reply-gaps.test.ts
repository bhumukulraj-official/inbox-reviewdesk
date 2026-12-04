// Integration gap tests for the reply-draft module (prompt 51; RD-F3-F,
// RD-05, X-SEC1). The F3 suite proves fill, idempotency, edit, stale
// writes, the posted lock and cross-operator denial; these tests cover
// the branches the coverage report flagged: the typed 422 mapping when
// an approved template body carries a foreign placeholder, the
// REPLY_VERSION_LIMIT environment fallback for the cap, and the
// fail-closed business-scope guards. Real PostgreSQL, truncated per
// test; synthetic data only.
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { Actor } from "@/domain/auth/can";
import { createFillDraft, saveReplyEdit } from "@/domain/reply/draft";
import { PrismaClient } from "@/generated/prisma/client";

import { testClient, truncateAll } from "./helpers/db";

const FIXED_NOW = new Date("2026-11-01T09:00:00Z");

let prisma: PrismaClient;
let businessA: string;
let reviewId: string;
let operatorA: Extract<Actor, { kind: "operator" }>;

async function setupReview(rating: number, body: string): Promise<string> {
  const business = await prisma.business.create({
    data: { id: randomUUID(), name: "Synthetic Reply-Gaps Business" },
  });
  businessA = business.id;
  operatorA = { kind: "operator", actorId: randomUUID(), businessId: businessA };
  const review = await prisma.review.create({
    data: {
      id: randomUUID(),
      businessId: businessA,
      seedReviewId: `reply-gaps-${rating}`,
      seedVersion: 1,
      sourceLabel: "synthetic",
      locationLabel: "Synthetic Reply-Gaps Location",
      rating,
      authorLabel: "Synthetic Reply-Gaps Author",
      text: "Synthetic review text for the draft gap tests.",
      reviewedAt: FIXED_NOW,
    },
  });
  await prisma.replyTemplate.create({
    data: {
      id: randomUUID(),
      businessId: businessA,
      rating,
      version: 1,
      body,
      variables: ["authorLabel"],
      approvedBy: "synthetic-fixture",
    },
  });
  return review.id;
}

beforeAll(() => {
  prisma = testClient();
});

beforeEach(async () => {
  await truncateAll(prisma);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("draft creation error mapping (RD-F3-F)", () => {
  it("maps an unapproved placeholder in an approved template to 422 with no partial draft", async () => {
    reviewId = await setupReview(
      3,
      "Hello {{authorLabel}}, regarding {{unknownVar}} — synthetic body.",
    );
    await expect(createFillDraft(prisma, operatorA, reviewId)).rejects.toMatchObject({
      status: 422,
      code: "unknown_placeholder",
    });
    // No partial draft: the transaction rolled back or never wrote.
    expect(await prisma.replyDraft.count()).toBe(0);
  });
});

describe("version cap from the environment (RD-F3-F, RD-05)", () => {
  it("enforces REPLY_VERSION_LIMIT when no explicit limit is passed", async () => {
    vi.stubEnv("REPLY_VERSION_LIMIT", "2");
    reviewId = await setupReview(4, "Hello {{authorLabel}} — thanks for visiting us.");
    const filled = await createFillDraft(prisma, operatorA, reviewId);
    expect(filled.created).toBe(true);

    const v2 = await saveReplyEdit(prisma, operatorA, filled.draft.id, 1, "Synthetic edit one.");
    expect(v2.version).toBe(2);

    // The review now holds two versions and the cap is two: the next
    // edit is a typed 409 and no third version exists.
    await expect(
      saveReplyEdit(prisma, operatorA, v2.id, 2, "Synthetic edit two."),
    ).rejects.toMatchObject({ status: 409, code: "version_limit_reached" });
    const versions = await prisma.replyDraft.count({ where: { reviewId } });
    expect(versions).toBe(2);
  });
});

describe("fail-closed business scope (X-SEC1)", () => {
  it("denies an operator actor that carries no business scope on fill and edit", async () => {
    reviewId = await setupReview(5, "Hello {{authorLabel}} — synthetic body.");
    const noScope: Actor = { kind: "operator", actorId: randomUUID(), businessId: "" };
    await expect(createFillDraft(prisma, noScope, reviewId)).rejects.toMatchObject({
      status: 403,
    });
    // Nothing was written by the denied fill.
    expect(await prisma.replyDraft.count()).toBe(0);

    // With a real draft present, the denied edit changes nothing.
    const filled = await createFillDraft(prisma, operatorA, reviewId);
    await expect(
      saveReplyEdit(prisma, noScope, filled.draft.id, 1, "Synthetic denied edit."),
    ).rejects.toMatchObject({ status: 403 });
    const versions = await prisma.replyDraft.findMany({ where: { reviewId } });
    expect(versions).toHaveLength(1);
    expect(versions[0]?.version).toBe(1);
  });
});
