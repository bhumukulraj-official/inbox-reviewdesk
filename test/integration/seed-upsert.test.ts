// Seed-import idempotent-upsert pattern tests (prompt 16; S6 idempotent
// seed; ARCHITECTURE §State flow: re-seeding the same review/list version
// is idempotent, a new seed version preserves prior reply/posted evidence).
// Synthetic data only.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { upsertSeedReview, type SeedReviewData } from "@/domain/seed/upsert";
import { PrismaClient } from "@/generated/prisma/client";

import { testClient, truncateAll } from "./helpers/db";

const FIXED_NOW = new Date("2026-11-01T09:00:00Z");
const NEWER_NOW = new Date("2026-11-02T09:00:00Z");
const FIXED_ID = "11111111-1111-4111-8111-111111111111";
const FIRST_TEXT = "Synthetic first-version review text.";
const SECOND_TEXT = "Synthetic second-version review text.";
const OVERWRITE_ATTEMPT = "Synthetic text that must NOT overwrite at the same version.";

let prisma: PrismaClient;
let businessId: string;
let otherBusinessId: string;

function seedData(overrides: Partial<SeedReviewData> = {}): SeedReviewData {
  return {
    businessId,
    seedReviewId: "seed-001",
    seedVersion: 1,
    sourceLabel: "synthetic",
    locationLabel: "Synthetic Upsert Location",
    rating: 3,
    authorLabel: "Synthetic Upsert Author",
    text: FIRST_TEXT,
    reviewedAt: FIXED_NOW,
    ...overrides,
  };
}

beforeAll(() => {
  prisma = testClient();
});

beforeEach(async () => {
  await truncateAll(prisma);
  const a = await prisma.business.create({
    data: { id: randomUUID(), name: "Synthetic Upsert Business A" },
  });
  const b = await prisma.business.create({
    data: { id: randomUUID(), name: "Synthetic Upsert Business B" },
  });
  businessId = a.id;
  otherBusinessId = b.id;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("upsertSeedReview (idempotent seed pattern)", () => {
  it("creates once and returns the existing row on re-import", async () => {
    const first = await upsertSeedReview(prisma, seedData(), { newId: () => FIXED_ID });
    expect(first.created).toBe(true);
    expect(first.updated).toBe(false);
    expect(first.review.id).toBe(FIXED_ID);
    expect(first.review.status).toBe("received");
    expect(first.review.businessId).toBe(businessId);

    // Same seed review ID and same list version: idempotent no-op, even
    // when the payload differs — first write at a version wins.
    const second = await upsertSeedReview(prisma, seedData({ text: OVERWRITE_ATTEMPT }));
    expect(second.created).toBe(false);
    expect(second.updated).toBe(false);
    expect(second.review.id).toBe(FIXED_ID);
    expect(second.review.text).toBe(FIRST_TEXT);

    const count = await prisma.review.count({ where: { businessId } });
    expect(count).toBe(1);
  });

  it("a new seed version updates content but preserves operator state", async () => {
    await upsertSeedReview(prisma, seedData(), { newId: () => FIXED_ID });
    await prisma.review.update({ where: { id: FIXED_ID }, data: { status: "answered" } });

    const result = await upsertSeedReview(
      prisma,
      seedData({ seedVersion: 2, text: SECOND_TEXT, reviewedAt: NEWER_NOW }),
    );
    expect(result.created).toBe(false);
    expect(result.updated).toBe(true);
    expect(result.review.id).toBe(FIXED_ID);
    expect(result.review.text).toBe(SECOND_TEXT);
    expect(result.review.seedVersion).toBe(2);
    // The operator's state-machine position survives re-seeding (evidence
    // in reply_draft/posted_mark references the same review id and is
    // untouched by the update).
    expect(result.review.status).toBe("answered");
    const count = await prisma.review.count({ where: { businessId } });
    expect(count).toBe(1);
  });

  it("scopes by business: the same seed id yields one row per business", async () => {
    const a = await upsertSeedReview(prisma, seedData());
    const b = await upsertSeedReview(prisma, seedData({ businessId: otherBusinessId }));
    expect(a.created).toBe(true);
    expect(b.created).toBe(true);
    expect(b.review.id).not.toBe(a.review.id);
    expect(b.review.businessId).toBe(otherBusinessId);
    await expect(prisma.review.count({ where: { businessId } })).resolves.toBe(1);
    await expect(prisma.review.count({ where: { businessId: otherBusinessId } })).resolves.toBe(1);
  });

  it("repeated imports never duplicate (X-ST3 at the pattern level)", async () => {
    for (let i = 0; i < 3; i += 1) {
      const result = await upsertSeedReview(prisma, seedData());
      expect(result.created).toBe(i === 0);
    }
    await expect(prisma.review.count()).resolves.toBe(1);
  });
});
