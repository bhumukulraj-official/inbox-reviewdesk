// Ordering rules (prompt 21; F2; RD-03 / G9). Pure and total: the same
// set of reviews in any input order produces the identical output, and
// the final tie-break is seedReviewId ascending, so the order can never
// depend on arrival sequence. Rule versions are code constants (G9):
// changing behaviour requires a new version, never an edit of an old
// one. The env labels (UNANSWERED_FIRST_RULE, REVIEW_TIE_BREAK,
// ANSWERED_DEFINITION in src/lib/env.ts) record the approved version
// strings and their defaults match these constants.
export const ORDERING_RULE_VERSION = "unanswered-first-v1";

export interface OrderableItem {
  seedReviewId: string;
  reviewedAt: Date;
  answered: boolean;
  /** Carried for display only — the rating never enters the comparator. */
  rating?: number;
}

export class UnknownRuleVersionError extends Error {
  constructor(version: string) {
    super(`Unknown ordering rule version: ${version}`);
    this.name = "UnknownRuleVersionError";
  }
}

// RD-03 (fixture-answered-or-posted-v1): a review is answered when its
// fixture status is `answered` or its latest posted mark is `posted`.
// Nothing else answers — no sentiment, no score, no model (SCOPE.md).
export function classifyAnswered(
  review: { status: string },
  latestMark: "posted" | "unposted" | null,
): boolean {
  return review.status === "answered" || latestMark === "posted";
}

function compare(a: OrderableItem, b: OrderableItem): number {
  // Unanswered first.
  if (a.answered !== b.answered) return a.answered ? 1 : -1;
  // Then oldest reviewedAt first (reviewedat tie-break v1).
  const timeDiff = a.reviewedAt.getTime() - b.reviewedAt.getTime();
  if (timeDiff !== 0) return timeDiff;
  // Then seedReviewId ascending — the tie-break that makes the order total.
  if (a.seedReviewId === b.seedReviewId) return 0;
  return a.seedReviewId < b.seedReviewId ? -1 : 1;
}

export function orderReviews<T extends OrderableItem>(
  items: readonly T[],
  ruleVersion: string,
): T[] {
  if (ruleVersion !== ORDERING_RULE_VERSION) {
    throw new UnknownRuleVersionError(ruleVersion);
  }
  // A copy: the input is never mutated (purity).
  return [...items].sort(compare);
}
