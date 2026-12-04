// Retention purge + erasure tests — prompt 39 (G11; RD-05; X-RET1).
// Dry run changes nothing; --apply anonymises exactly the expired rows;
// skeletons (IDs, versions, timestamps, marks) remain; external
// references are nulled through the reviewed path (trigger disabled for
// the transaction only); audit rows are NEVER deleted (G11); audit rows
// contain no review or reply text. Synthetic data only.
//
// Aging note: Prisma's @updatedAt overrides explicit values and the DB
// triggers reject UPDATEs on posted_mark, so aging uses raw SQL for
// review/reply rows and an explicit old createdAt at mark creation.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { REDACTED_PLACEHOLDER, purgeExpired } from "@/domain/privacy/purge";
import { eraseReview } from "../../scripts/erase-review";
import { importSeed } from "@/domain/seed/import";
import { createFillDraft } from "@/domain/reply/draft";
import type { Actor } from "@/domain/auth/can";
import { PrismaClient } from "@/generated/prisma/client";

import { testClient, truncateAll } from "./helpers/db";

let prisma: PrismaClient;
let businessA: string;
let operator: Extract<Actor, { kind: "operator" }>;
let fixtureRaw: { reviews: Array<{ seedReviewId: string }> };

beforeAll(() => {
  prisma = testClient();
  fixtureRaw = JSON.parse(
    readFileSync("fixtures/seed-reviews.synthetic.json", "utf8"),
  ) as typeof fixtureRaw;
});

beforeEach(async () => {
  await truncateAll(prisma);
  const a = await prisma.business.create({
    data: { id: randomUUID(), name: "Synthetic Retention Business" },
  });
  businessA = a.id;
  operator = { kind: "operator", actorId: randomUUID(), businessId: businessA };
  await importSeed(prisma, operator, fixtureRaw, { maxReviews: 500 });
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function reviewId(seedReviewId: string): Promise<string> {
  const review = await prisma.review.findFirstOrThrow({
    where: { businessId: businessA, seedReviewId },
  });
  return review.id;
}

/** Age a review or reply row with raw SQL (bypasses @updatedAt magic).
 * Column names are quoted camelCase — the schema has no field @map. */
async function ageRow(
  table: "review" | "reply_draft",
  column: "reviewedAt" | "createdAt",
  id: string,
  days: number,
): Promise<void> {
  const when = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  await prisma.$executeRawUnsafe(`UPDATE ${table} SET "${column}" = $1 WHERE id = $2`, when, id);
}

async function daysAgo(days: number): Promise<Date> {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

describe("purgeExpired (RD-05; G11)", () => {
  it("does nothing when retention days are 0 (the RD-05 default)", async () => {
    const result = await purgeExpired(
      prisma,
      { replyRetentionDays: 0, auditRetentionDays: 0 },
      true,
    );
    expect(result).toMatchObject({
      reviewsAnonymised: 0,
      repliesAnonymised: 0,
      referencesNulled: 0,
    });
    const review = await prisma.review.findFirstOrThrow({ where: { businessId: businessA } });
    expect(review.text).not.toBe(REDACTED_PLACEHOLDER);
  });

  it("dry run reports counts and changes nothing", async () => {
    const id = await reviewId("synthetic-001");
    await ageRow("review", "reviewedAt", id, 100);
    const before = await prisma.review.findUniqueOrThrow({ where: { id } });
    const result = await purgeExpired(
      prisma,
      { replyRetentionDays: 90, auditRetentionDays: 0 },
      false,
    );
    expect(result.dryRun).toBe(true);
    expect(result.reviewsAnonymised).toBe(1);
    const after = await prisma.review.findUniqueOrThrow({ where: { id } });
    expect(after.text).toBe(before.text); // unchanged
    expect(after.authorLabel).toBe(before.authorLabel);
  });

  it("--apply anonymises exactly the expired rows and keeps skeletons", async () => {
    const expiredId = await reviewId("synthetic-001");
    const freshId = await reviewId("synthetic-002");
    await ageRow("review", "reviewedAt", expiredId, 100);
    // A reply on the expired review, also aged.
    const filled = await createFillDraft(prisma, operator, expiredId);
    await ageRow("reply_draft", "createdAt", filled.draft.id, 100);
    // A posted mark with an external reference, created with an old
    // createdAt (the trigger rejects aging updates on marks).
    await prisma.postedMark.create({
      data: {
        id: randomUUID(),
        businessId: businessA,
        replyDraftId: filled.draft.id,
        status: "posted",
        externalReference: "Synthetic ref to null",
        postedAt: await daysAgo(100),
        createdAt: await daysAgo(100),
        actor: operator.actorId,
      },
    });

    const result = await purgeExpired(
      prisma,
      { replyRetentionDays: 90, auditRetentionDays: 0 },
      true,
    );
    expect(result.reviewsAnonymised).toBe(1);
    expect(result.repliesAnonymised).toBe(1);
    expect(result.referencesNulled).toBe(1);

    // Expired row: text and author anonymised, skeleton kept.
    const expired = await prisma.review.findUniqueOrThrow({ where: { id: expiredId } });
    expect(expired.text).toBe(REDACTED_PLACEHOLDER);
    expect(expired.authorLabel).toBe(REDACTED_PLACEHOLDER);
    expect(expired.id).toBe(expiredId); // skeleton: id kept
    expect(expired.reviewedAt).toBeInstanceOf(Date); // timestamps kept
    // Fresh row untouched.
    const fresh = await prisma.review.findUniqueOrThrow({ where: { id: freshId } });
    expect(fresh.text).not.toBe(REDACTED_PLACEHOLDER);
    // Reply version skeleton kept, text anonymised.
    const reply = await prisma.replyDraft.findUniqueOrThrow({ where: { id: filled.draft.id } });
    expect(reply.text).toBe(REDACTED_PLACEHOLDER);
    expect(reply.version).toBe(1);
    // Mark skeleton kept, reference nulled through the reviewed path.
    const mark = await prisma.postedMark.findFirstOrThrow({
      where: { replyDraftId: filled.draft.id },
    });
    expect(mark.externalReference).toBeNull();
    expect(mark.status).toBe("posted"); // skeleton kept
    // The append-only trigger is re-enabled after the transaction.
    await expect(
      prisma.postedMark.update({
        where: { id: mark.id },
        data: { status: "unposted", reason: "Should fail." },
      }),
    ).rejects.toThrow(/append-only/);
  });

  it("leaves no original review or reply text in any table after --apply (G12)", async () => {
    const id = await reviewId("synthetic-003");
    await ageRow("review", "reviewedAt", id, 100);
    const filled = await createFillDraft(prisma, operator, id);
    await ageRow("reply_draft", "createdAt", filled.draft.id, 100);
    const secret = await prisma.review.findUniqueOrThrow({ where: { id } });
    const secretReply = filled.draft.text;

    await purgeExpired(prisma, { replyRetentionDays: 90, auditRetentionDays: 0 }, true);

    // The original text exists nowhere: not in reviews, not in replies.
    const reviewCount = await prisma.review.count({
      where: {
        OR: [
          { text: { contains: secret.text.slice(0, 40) } },
          { authorLabel: { contains: secret.authorLabel } },
        ],
      },
    });
    expect(reviewCount).toBe(0);
    const replyCount = await prisma.replyDraft.count({
      where: { text: { contains: secretReply.slice(0, 40) } },
    });
    expect(replyCount).toBe(0);
    // And the audit table keeps its skeleton rows without any text.
    const auditRows = await prisma.auditEntry.findMany({ where: { businessId: businessA } });
    expect(JSON.stringify(auditRows)).not.toContain(secret.text);
  });

  it("never deletes audit rows even when AUDIT_RETENTION_DAYS > 0 (G11)", async () => {
    const before = await prisma.auditEntry.count({ where: { businessId: businessA } });
    expect(before).toBeGreaterThan(0); // the seed import audited
    const result = await purgeExpired(
      prisma,
      { replyRetentionDays: 0, auditRetentionDays: 30 },
      true,
    );
    expect(result).toMatchObject({
      reviewsAnonymised: 0,
      repliesAnonymised: 0,
      referencesNulled: 0,
    });
    const after = await prisma.auditEntry.count({ where: { businessId: businessA } });
    expect(after).toBe(before); // skeletons remain (G11)
  });
});

describe("eraseReview (G11)", () => {
  it("anonymises one review and keeps every skeleton", async () => {
    const id = await reviewId("synthetic-005");
    const filled = await createFillDraft(prisma, operator, id);
    await prisma.postedMark.create({
      data: {
        id: randomUUID(),
        businessId: businessA,
        replyDraftId: filled.draft.id,
        status: "posted",
        externalReference: "Synthetic ref to erase",
        postedAt: new Date("2026-11-08T09:00:00Z"),
        actor: operator.actorId,
      },
    });

    const dry = await eraseReview(prisma, businessA, {
      seedReviewId: "synthetic-005",
      apply: false,
    });
    expect(dry.dryRun).toBe(true);
    expect(dry.repliesAnonymised).toBe(1);
    const before = await prisma.review.findUniqueOrThrow({ where: { id } });
    expect(before.text).not.toBe(REDACTED_PLACEHOLDER); // dry run changed nothing

    const result = await eraseReview(prisma, businessA, {
      seedReviewId: "synthetic-005",
      apply: true,
    });
    expect(result.reviewsAnonymised).toBe(1);
    expect(result.repliesAnonymised).toBe(1);
    expect(result.referencesNulled).toBe(1);

    const after = await prisma.review.findUniqueOrThrow({ where: { id } });
    expect(after.text).toBe(REDACTED_PLACEHOLDER);
    expect(after.authorLabel).toBe(REDACTED_PLACEHOLDER);
    expect(after.id).toBe(id); // skeleton kept
    const reply = await prisma.replyDraft.findUniqueOrThrow({ where: { id: filled.draft.id } });
    expect(reply.text).toBe(REDACTED_PLACEHOLDER);
    expect(reply.version).toBe(1); // version skeleton kept
    const mark = await prisma.postedMark.findFirstOrThrow({
      where: { replyDraftId: filled.draft.id },
    });
    expect(mark.externalReference).toBeNull();
    expect(mark.status).toBe("posted"); // mark skeleton kept
    // No original text remains in any table (G12); the audit skeleton
    // rows (from the seed import) carry no text either.
    const remaining = await prisma.review.count({
      where: { text: { contains: before.text.slice(0, 40) } },
    });
    expect(remaining).toBe(0);
    const audit = await prisma.auditEntry.findMany({ where: { businessId: businessA } });
    expect(JSON.stringify(audit)).not.toContain(before.text);
    // The append-only trigger is re-enabled after erasure.
    await expect(
      prisma.postedMark.update({
        where: { id: mark.id },
        data: { status: "unposted", reason: "Should fail." },
      }),
    ).rejects.toThrow(/append-only/);
  });

  it("throws for an unknown seedReviewId (no silent no-op)", async () => {
    await expect(
      eraseReview(prisma, businessA, { seedReviewId: "does-not-exist", apply: true }),
    ).rejects.toThrow("review not found");
  });
});
