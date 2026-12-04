// Breach-readiness queries (prompt 39; §S1 logging: audit answers what,
// when, how many, which data — with no review text). These read the audit
// table and the application log shape only; they never select review or
// reply content.
import type { PrismaClient } from "@/generated/prisma/client";

export interface BreachSummary {
  /** How many audited actions of each kind, newest first. */
  actions: Array<{ action: string; outcome: string; count: number }>;
  /** When the most recent activity of each kind happened. */
  lastSeen: Record<string, string | null>;
  /** How many reviews exist (the blast radius of a review-table breach). */
  reviewCount: number;
  /** Which data fields the review table exposes (for the notice). */
  reviewFields: string[];
}

const REVIEW_DATA_FIELDS = [
  "authorLabel",
  "text",
  "reviewedAt",
  "seedReviewId",
  "sourceLabel",
  "locationLabel",
] as const;

/**
 * Summarise recent audit activity for a breach assessment: what happened
 * (action + outcome), when (last seen), how many (counts) and which data
 * fields are exposed (the review table's personal columns). No review or
 * reply text is selected anywhere.
 */
export async function breachSummary(db: PrismaClient, businessId: string): Promise<BreachSummary> {
  const grouped = await db.auditEntry.groupBy({
    by: ["action", "outcome"],
    where: { businessId },
    _count: { _all: true },
    _max: { createdAt: true },
  });
  const reviewCount = await db.review.count({ where: { businessId } });
  return {
    actions: grouped.map((g) => ({
      action: g.action,
      outcome: g.outcome,
      count: g._count._all,
    })),
    lastSeen: Object.fromEntries(
      grouped.map((g) => [`${g.action}:${g.outcome}`, g._max.createdAt?.toISOString() ?? null]),
    ),
    reviewCount,
    reviewFields: [...REVIEW_DATA_FIELDS],
  };
}
