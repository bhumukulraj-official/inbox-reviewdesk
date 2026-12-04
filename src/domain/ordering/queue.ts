// Queue read (prompt 21; F2). One scoped read: reviews with their latest
// draft and latest posted mark in a single Prisma query with nested
// include — a constant number of queries regardless of review count, no
// per-row queries (02-STANDARDS.md §S6). Items are classified by the
// approved answered rule and ordered by the versioned rule (RD-03/G9).
// The view is `unanswered` (default) or `all`; anything else is a 400
// envelope (mapped by src/lib/errors.ts). Business scope comes from the
// session actor only; both operator and worker may read (the capability
// matrix grants workers no status-changing action).
import type { Actor } from "@/domain/auth/can";
import { AuthorizationError, requireCapability } from "@/domain/auth/guard";
import type { PrismaClient } from "@/generated/prisma/client";
import { HttpError } from "@/lib/errors";

import { classifyAnswered, ORDERING_RULE_VERSION, orderReviews } from "./rules";

export type QueueView = "unanswered" | "all";

export interface QueueItem {
  position: number;
  id: string;
  seedReviewId: string;
  rating: number;
  authorLabel: string;
  text: string;
  reviewedAt: Date;
  status: string;
  answered: boolean;
  statusLabel: "Answered" | "Unanswered";
  sourceLabel: string;
  locationLabel: string;
  latestDraftId: string | null;
  latestDraftVersion: number | null;
  latestMarkStatus: "posted" | "unposted" | null;
}

export async function readQueue(
  db: PrismaClient,
  actor: Actor,
  view: string,
): Promise<QueueItem[]> {
  const { actor: checked } = requireCapability(actor, "read_reviews");
  const businessId = checked.businessId;
  if (!businessId) throw new AuthorizationError(403, "Not allowed");
  if (view !== "unanswered" && view !== "all") {
    throw new HttpError(400, "invalid_view", "Invalid view parameter");
  }

  const rows = await db.review.findMany({
    where: { businessId },
    orderBy: { seedReviewId: "asc" },
    include: {
      drafts: {
        // The newest draft version is the current reply (G6 blocks edits
        // while a posted mark is active, so its latest mark is current).
        orderBy: { version: "desc" },
        take: 1,
        include: {
          postedMarks: {
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: 1,
          },
        },
      },
    },
  });

  const ordered = orderReviews(
    rows.map((row) => {
      const latestDraft = row.drafts[0] ?? null;
      const latestMark = latestDraft?.postedMarks[0] ?? null;
      const answered = classifyAnswered({ status: row.status }, latestMark?.status ?? null);
      return {
        id: row.id,
        seedReviewId: row.seedReviewId,
        rating: row.rating,
        authorLabel: row.authorLabel,
        text: row.text,
        reviewedAt: row.reviewedAt,
        status: row.status,
        answered,
        statusLabel: answered ? ("Answered" as const) : ("Unanswered" as const),
        sourceLabel: row.sourceLabel,
        locationLabel: row.locationLabel,
        latestDraftId: latestDraft?.id ?? null,
        latestDraftVersion: latestDraft?.version ?? null,
        latestMarkStatus: latestMark?.status ?? null,
      };
    }),
    ORDERING_RULE_VERSION,
  );

  return ordered
    .filter((item) => view === "all" || !item.answered)
    .map((item, index) => ({ ...item, position: index + 1 }));
}
