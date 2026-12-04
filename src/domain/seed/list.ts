// Review list reader (prompt 20; F1). Operator- and worker-scoped read
// (`read_reviews`); business scope comes from the session actor only.
// Order is stable by seedReviewId until F2 defines the queue order; the
// source label travels with every item so the UI can state the data is
// synthetic/client-approved and never live Google (RD-02).
import type { Actor } from "@/domain/auth/can";
import { AuthorizationError, requireCapability } from "@/domain/auth/guard";
import type { PrismaClient } from "@/generated/prisma/client";

export interface ReviewListItem {
  id: string;
  seedReviewId: string;
  rating: number;
  authorLabel: string;
  text: string;
  reviewedAt: Date;
  status: string;
  sourceLabel: string;
  locationLabel: string;
}

export async function listReviews(db: PrismaClient, actor: Actor): Promise<ReviewListItem[]> {
  const { actor: checked } = requireCapability(actor, "read_reviews");
  const businessId = checked.businessId;
  if (!businessId) throw new AuthorizationError(403, "Not allowed");

  const rows = await db.review.findMany({
    where: { businessId },
    orderBy: { seedReviewId: "asc" },
  });
  return rows.map((row) => ({
    id: row.id,
    seedReviewId: row.seedReviewId,
    rating: row.rating,
    authorLabel: row.authorLabel,
    text: row.text,
    reviewedAt: row.reviewedAt,
    status: row.status,
    sourceLabel: row.sourceLabel,
    locationLabel: row.locationLabel,
  }));
}
