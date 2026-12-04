// Gap-pass tests for the ordering comparator (prompt 50; X-ST2). The
// property suite in ordering.test.ts generates unique seedReviewIds, so
// the equal-id branch of the comparator (the `return 0` tie in
// ordering/rules.ts) was never exercised. These tests give rows the same
// seedReviewId and the same reviewedAt — distinguishable only by the
// display-only rating — and prove the comparator stays total and the sort
// stable: equal comparator keys keep input order, and the sequence of
// comparator keys never depends on arrival order. Synthetic data only.
import { describe, expect, it } from "vitest";
import fc from "fast-check";

import { ORDERING_RULE_VERSION, orderReviews, type OrderableItem } from "@/domain/ordering/rules";

const T1 = new Date("2026-11-01T08:00:00Z");
const T2 = new Date("2026-11-02T08:00:00Z");

function item(seedReviewId: string, rating: number, reviewedAt: Date = T1): OrderableItem {
  return { seedReviewId, reviewedAt, answered: false, rating };
}

// The comparator key: the only fields that decide order. Two rows with
// equal keys are comparator-equal, and a stable sort must keep them in
// input order whatever their ratings say.
function key(entry: OrderableItem): string {
  return `${entry.answered ? 1 : 0}|${entry.reviewedAt.getTime()}|${entry.seedReviewId}`;
}

describe("orderReviews with equal seedReviewIds (X-ST2)", () => {
  it("keeps comparator-equal rows in input order — the equal-id tie is stable", () => {
    const high = item("synthetic-dup", 5);
    const low = item("synthetic-dup", 1);
    // Same id, same timestamp, same answered flag: the comparator can
    // only return 0, so the sort is stable and ratings never reorder.
    expect(orderReviews([high, low], ORDERING_RULE_VERSION).map((row) => row.rating)).toEqual([
      5, 1,
    ]);
    expect(orderReviews([low, high], ORDERING_RULE_VERSION).map((row) => row.rating)).toEqual([
      1, 5,
    ]);
  });

  it("is permutation invariant and total when ids and timestamps repeat", () => {
    const idPool = ["synthetic-a", "synthetic-b"];
    const timePool = [T1, T2];
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            seedReviewId: fc.constantFrom(...idPool),
            reviewedAt: fc.constantFrom(...timePool),
            answered: fc.boolean(),
            rating: fc.integer({ min: 1, max: 5 }),
          }),
          { minLength: 2, maxLength: 20 },
        ),
        fc.array(fc.nat({ max: 1000 }), { minLength: 20, maxLength: 20 }),
        (base, noise) => {
          const permutation = base.map((_, index) => index).sort((a, b) => noise[a] - noise[b]);
          const permuted = permutation.map((index) => base[index]);

          const fromOriginal = orderReviews(base, ORDERING_RULE_VERSION);
          const fromPermuted = orderReviews(permuted, ORDERING_RULE_VERSION);

          // Totality: the comparator key never decreases along the output,
          // even when ids and timestamps repeat.
          for (let index = 1; index < fromOriginal.length; index += 1) {
            expect(key(fromOriginal[index]) >= key(fromOriginal[index - 1])).toBe(true);
          }
          // Order independence: the sequence of keys is identical for any
          // input permutation. Rows with equal keys may swap (stability),
          // but they are comparator-equal, so the key sequence cannot move.
          expect(fromOriginal.map(key)).toEqual(fromPermuted.map(key));
        },
      ),
    );
  });
});
