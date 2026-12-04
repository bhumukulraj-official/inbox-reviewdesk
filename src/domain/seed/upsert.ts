// Idempotent seed-import upsert (prompt 16; 02-STANDARDS.md §S6 and
// ARCHITECTURE §State flow: re-seeding the same review/list version is
// idempotent; a new seed version preserves prior reply/posted evidence).
// Keyed by the database unique constraint (businessId, seedReviewId):
//   - existing row, same seedVersion → no-op, first write at a version wins;
//   - existing row, new seedVersion  → seed-owned content refreshes; the
//     operator's status, the review id and the reply_draft/posted_mark
//     evidence (all referencing the review id) are untouched;
//   - missing row → create; a unique-violation race re-reads the winner.
// Prompt 20 (F1) builds fixture validation, list-version bookkeeping and
// the seed_import audit row on top of this pattern.
import { uuidIds } from "@/lib/ids";

import type { PrismaClient, Review } from "@/generated/prisma/client";

export interface SeedReviewData {
  businessId: string;
  seedReviewId: string;
  seedVersion: number;
  sourceLabel: string;
  locationLabel: string;
  rating: number;
  authorLabel: string;
  text: string;
  reviewedAt: Date;
}

export interface SeedUpsertDeps {
  newId?: () => string;
}

export interface SeedUpsertResult {
  review: Review;
  created: boolean;
  updated: boolean;
}

function uniqueKey(data: SeedReviewData): {
  businessId_seedReviewId: { businessId: string; seedReviewId: string };
} {
  return {
    businessId_seedReviewId: {
      businessId: data.businessId,
      seedReviewId: data.seedReviewId,
    },
  };
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2002"
  );
}

export async function upsertSeedReview(
  prisma: PrismaClient,
  data: SeedReviewData,
  deps: SeedUpsertDeps = {},
): Promise<SeedUpsertResult> {
  const newId = deps.newId ?? uuidIds.newId;
  const existing = await prisma.review.findUnique({ where: uniqueKey(data) });
  if (existing) {
    if (existing.seedVersion === data.seedVersion) {
      return { review: existing, created: false, updated: false };
    }
    const updated = await prisma.review.update({
      where: { id: existing.id },
      data: {
        seedVersion: data.seedVersion,
        sourceLabel: data.sourceLabel,
        locationLabel: data.locationLabel,
        rating: data.rating,
        authorLabel: data.authorLabel,
        text: data.text,
        reviewedAt: data.reviewedAt,
      },
    });
    return { review: updated, created: false, updated: true };
  }
  try {
    const review = await prisma.review.create({ data: { id: newId(), ...data } });
    return { review, created: true, updated: false };
  } catch (error) {
    if (isUniqueViolation(error)) {
      // Lost a concurrent import race: the winner's row is the answer.
      const raced = await prisma.review.findUnique({ where: uniqueKey(data) });
      if (raced) return { review: raced, created: false, updated: false };
    }
    throw error;
  }
}
