// Database rule tests (prompt 14 acceptance; 02-STANDARDS.md §S6: constraints
// in the database as well as in code). Synthetic data only — no review text
// from real people, no secrets (G12).
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { PrismaClient } from "@/generated/prisma/client";

import { seedFromFixture } from "../../scripts/seed-dev";
import { testClient, truncateAll } from "./helpers/db";

const FIXED_NOW = new Date("2026-11-01T09:00:00Z");

let prisma: PrismaClient;
let businessId: string;

async function makeBusiness(name = "Synthetic Constraint Business"): Promise<string> {
  const business = await prisma.business.create({
    data: { id: randomUUID(), name },
  });
  return business.id;
}

async function makeReview(
  overrides: Partial<{
    businessId: string;
    seedReviewId: string;
    rating: number;
    reviewedAt: Date;
  }> = {},
) {
  return prisma.review.create({
    data: {
      id: randomUUID(),
      businessId: overrides.businessId ?? businessId,
      seedReviewId: overrides.seedReviewId ?? `seed-${randomUUID()}`,
      seedVersion: 1,
      sourceLabel: "synthetic",
      locationLabel: "Synthetic Test Location",
      rating: overrides.rating ?? 3,
      authorLabel: "Synthetic Constraint Author",
      text: "Synthetic constraint-test review text.",
      reviewedAt: overrides.reviewedAt ?? FIXED_NOW,
    },
  });
}

async function makeTemplate(rating = 3, version = 1, status: "approved" | "retired" = "approved") {
  return prisma.replyTemplate.create({
    data: {
      id: randomUUID(),
      businessId,
      rating,
      version,
      body: "Synthetic template body for {{authorLabel}} at {{businessName}}.",
      variables: ["authorLabel", "businessName"],
      status,
      approvedBy: "synthetic-fixture",
    },
  });
}

async function makeDraft(reviewId: string, templateId: string, version = 1) {
  return prisma.replyDraft.create({
    data: {
      id: randomUUID(),
      businessId,
      reviewId,
      templateId,
      templateVersion: 1,
      text: "Synthetic draft text version " + String(version) + ".",
      editedBy: randomUUID(),
      version,
    },
  });
}

async function makePostedMark(
  replyDraftId: string,
  status: "posted" | "unposted",
  reason?: string | null,
) {
  return prisma.postedMark.create({
    data: {
      id: randomUUID(),
      businessId,
      replyDraftId,
      status,
      postedAt: FIXED_NOW,
      actor: randomUUID(),
      reason: reason ?? null,
    },
  });
}

beforeAll(() => {
  prisma = testClient();
});

beforeEach(async () => {
  await truncateAll(prisma);
  businessId = await makeBusiness();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("migration applied database rules to an empty database", () => {
  it("has the append-only triggers and CHECK constraints from migration 2", async () => {
    const triggers = await prisma.$queryRaw<[{ count: number }]>`
      SELECT count(*)::int AS count FROM pg_trigger
      WHERE NOT tgisinternal
        AND tgrelid IN ('posted_mark'::regclass, 'audit_entry'::regclass)`;
    expect(triggers[0].count).toBe(4);
    const checks = await prisma.$queryRaw<[{ count: number }]>`
      SELECT count(*)::int AS count FROM pg_constraint
      WHERE conname IN ('review_rating_range_check', 'posted_mark_unposted_requires_reason_check')`;
    expect(checks[0].count).toBe(2);
    const partial = await prisma.$queryRaw<[{ count: number }]>`
      SELECT count(*)::int AS count FROM pg_indexes
      WHERE indexname = 'reply_template_one_approved_per_business_rating'`;
    expect(partial[0].count).toBe(1);
  });
});

describe("Review constraints (RD-F1-F, X-ST3, G5)", () => {
  it("rejects a duplicate seedReviewId inside one business", async () => {
    await makeReview({ seedReviewId: "dup-seed-1" });
    await expect(makeReview({ seedReviewId: "dup-seed-1" })).rejects.toThrow(
      /Unique|P2002|duplicate/i,
    );
  });

  it("allows the same seedReviewId under a different business (scope correctness)", async () => {
    await makeReview({ seedReviewId: "shared-seed" });
    const otherBusiness = await makeBusiness("Synthetic Second Constraint Business");
    await expect(
      makeReview({ seedReviewId: "shared-seed", businessId: otherBusiness }),
    ).resolves.toBeTruthy();
  });

  it("rejects rating 0 (G5 CHECK)", async () => {
    await expect(makeReview({ rating: 0 })).rejects.toThrow(
      /review_rating_range_check|check constraint|P2010/i,
    );
  });

  it("rejects rating 6 (G5 CHECK)", async () => {
    await expect(makeReview({ rating: 6 })).rejects.toThrow(
      /review_rating_range_check|check constraint|P2010/i,
    );
  });
});

describe("ReplyTemplate and ReplyDraft constraints (RD-F3, G7)", () => {
  it("rejects a duplicate reply version on one review", async () => {
    const review = await makeReview();
    const template = await makeTemplate();
    await makeDraft(review.id, template.id, 1);
    await expect(makeDraft(review.id, template.id, 1)).rejects.toThrow(/Unique|P2002|duplicate/i);
  });

  it("enforces one approved template per business and rating, retired duplicates allowed", async () => {
    await makeTemplate(3, 1, "approved");
    await expect(makeTemplate(3, 2, "approved")).rejects.toThrow(/Unique|P2002|duplicate/i);
    await expect(makeTemplate(3, 2, "retired")).resolves.toBeTruthy();
  });
});

describe("PostedMark constraints (ADR-004, append-only)", () => {
  it("rejects an unposted mark without a reason", async () => {
    const review = await makeReview();
    const template = await makeTemplate();
    const draft = await makeDraft(review.id, template.id);
    await expect(makePostedMark(draft.id, "unposted", null)).rejects.toThrow(
      /posted_mark_unposted_requires_reason_check|check constraint|P2010/i,
    );
  });

  it("rejects an unposted mark with a whitespace-only reason", async () => {
    const review = await makeReview();
    const template = await makeTemplate();
    const draft = await makeDraft(review.id, template.id);
    await expect(makePostedMark(draft.id, "unposted", "   ")).rejects.toThrow(
      /posted_mark_unposted_requires_reason_check|check constraint|P2010/i,
    );
  });

  it("accepts posted and unposted-with-reason marks", async () => {
    const review = await makeReview();
    const template = await makeTemplate();
    const draft = await makeDraft(review.id, template.id);
    await expect(makePostedMark(draft.id, "posted")).resolves.toBeTruthy();
    await expect(
      makePostedMark(draft.id, "unposted", "Customer asked to retract the reply."),
    ).resolves.toBeTruthy();
  });

  it("rejects UPDATE on posted_mark (append-only trigger)", async () => {
    const review = await makeReview();
    const template = await makeTemplate();
    const draft = await makeDraft(review.id, template.id);
    const mark = await makePostedMark(draft.id, "posted");
    await expect(
      prisma.postedMark.update({ where: { id: mark.id }, data: { status: "unposted" } }),
    ).rejects.toThrow(/append-only/i);
  });

  it("rejects DELETE on posted_mark (append-only trigger)", async () => {
    const review = await makeReview();
    const template = await makeTemplate();
    const draft = await makeDraft(review.id, template.id);
    const mark = await makePostedMark(draft.id, "posted");
    await expect(prisma.postedMark.delete({ where: { id: mark.id } })).rejects.toThrow(
      /append-only/i,
    );
  });
});

describe("AuditEntry constraints (append-only)", () => {
  async function makeAudit(actor: string) {
    return prisma.auditEntry.create({
      data: {
        id: randomUUID(),
        businessId,
        actor,
        action: "denied",
        resource: "seed",
        outcome: "denied",
      },
    });
  }

  it("rejects UPDATE on audit_entry", async () => {
    const entry = await makeAudit(randomUUID());
    await expect(
      prisma.auditEntry.update({ where: { id: entry.id }, data: { outcome: "success" } }),
    ).rejects.toThrow(/append-only/i);
  });

  it("rejects DELETE on audit_entry", async () => {
    const entry = await makeAudit(randomUUID());
    await expect(prisma.auditEntry.delete({ where: { id: entry.id } })).rejects.toThrow(
      /append-only/i,
    );
  });
});

describe("dev seed script idempotency (X-ST3 foundation; full case in prompt 20)", () => {
  const fixture = {
    label: "synthetic" as const,
    seedVersion: 1,
    business: { name: "Synthetic Idempotency Business" },
    location: "Synthetic Idempotency Location",
    templates: [
      {
        rating: 5,
        version: 1,
        body: "Thanks {{authorLabel}} — glad you liked {{businessName}}.",
        variables: ["authorLabel", "businessName"] as ("authorLabel" | "businessName")[],
        approvedBy: "synthetic-fixture",
      },
    ],
    reviews: [
      {
        seedReviewId: "idem-001",
        rating: 5,
        authorLabel: "Synthetic Idempotency Author",
        text: "Synthetic idempotency review text.",
        reviewedAt: "2026-11-02T10:00:00Z",
      },
      {
        seedReviewId: "idem-002",
        rating: 4,
        authorLabel: "Synthetic Idempotency Author Two",
        text: "Second synthetic review with the same timestamp.",
        reviewedAt: "2026-11-02T10:00:00Z",
      },
    ],
  };

  function deterministicDeps() {
    let n = 0;
    return {
      now: () => FIXED_NOW,
      newId: () => {
        n += 1;
        return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
      },
    };
  }

  it("re-running the same fixture version creates no duplicates", async () => {
    const first = await seedFromFixture(prisma, fixture, deterministicDeps());
    expect(first.created).toBe(2);
    expect(first.templatesCreated).toBe(1);
    const second = await seedFromFixture(prisma, fixture, deterministicDeps());
    expect(second.created).toBe(0);
    expect(second.unchanged).toBe(2);
    const count = await prisma.review.count({ where: { businessId: first.businessId } });
    expect(count).toBe(2);
  });

  it("a newer seed version preserves reply evidence (drafts survive re-seed)", async () => {
    const seeded = await seedFromFixture(prisma, fixture, deterministicDeps());
    const review = await prisma.review.findFirstOrThrow({
      where: { businessId: seeded.businessId, seedReviewId: "idem-001" },
    });
    const template = await prisma.replyTemplate.findFirstOrThrow({
      where: { businessId: seeded.businessId, rating: 5 },
    });
    await makeDraftOnBusiness(seeded.businessId, review.id, template.id);
    await makePostedMarkOnBusiness(seeded.businessId, review.id, template.id);

    const bumped = await seedFromFixture(
      prisma,
      { ...fixture, seedVersion: 2 },
      deterministicDeps(),
    );
    expect(bumped.updated).toBe(2);

    const after = await prisma.review.findFirstOrThrow({
      where: { businessId: seeded.businessId, seedReviewId: "idem-001" },
    });
    expect(after.seedVersion).toBe(2);
    // Re-seed never touches lifecycle status (transitions are prompt 21–23).
    expect(after.status).toBe("received");
    // Both the plain draft and the posted draft survive the re-seed.
    const drafts = await prisma.replyDraft.count({ where: { reviewId: review.id } });
    expect(drafts).toBe(2);
    const marks = await prisma.postedMark.count({ where: { businessId: seeded.businessId } });
    expect(marks).toBe(1); // posted evidence preserved (X-ST3)
  });
});

// Helpers that pin an explicit business id (the describe block above reseeds
// `businessId`, but seed-script rows live under their own business).
async function makeDraftOnBusiness(business: string, reviewId: string, templateId: string) {
  return prisma.replyDraft.create({
    data: {
      id: randomUUID(),
      businessId: business,
      reviewId,
      templateId,
      templateVersion: 1,
      text: "Synthetic preserved draft.",
      editedBy: randomUUID(),
      version: 1,
    },
  });
}

async function makePostedMarkOnBusiness(business: string, reviewId: string, templateId: string) {
  const draft = await prisma.replyDraft.create({
    data: {
      id: randomUUID(),
      businessId: business,
      reviewId,
      templateId,
      templateVersion: 1,
      text: "Synthetic posted draft.",
      editedBy: randomUUID(),
      version: 2,
    },
  });
  return prisma.postedMark.create({
    data: {
      id: randomUUID(),
      businessId: business,
      replyDraftId: draft.id,
      status: "posted",
      postedAt: FIXED_NOW,
      actor: randomUUID(),
    },
  });
}
