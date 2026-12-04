// Ordering rule tests — RD-F2 (prompt 21). Pure, total, deterministic:
// unanswered first, then oldest reviewedAt, then seedReviewId ascending
// (RD-03 / G9). Rating never enters the comparator. fast-check proves
// order independence and totality (X-ST2, 02-STANDARDS.md §S7).
// Synthetic data only.
import { describe, expect, it } from "vitest";
import fc from "fast-check";

import {
  classifyAnswered,
  ORDERING_RULE_VERSION,
  orderReviews,
  UnknownRuleVersionError,
  type OrderableItem,
} from "@/domain/ordering/rules";

const T1 = new Date("2026-11-01T08:00:00Z");
const T2 = new Date("2026-11-05T18:45:00Z");

function item(seedReviewId: string, reviewedAt: Date, answered = false, rating = 3): OrderableItem {
  return { seedReviewId, reviewedAt, answered, rating };
}

function ids(items: OrderableItem[]): string[] {
  return items.map((entry) => entry.seedReviewId);
}

describe("classifyAnswered (RD-03: fixture-answered-or-posted-v1)", () => {
  it("answers on fixture status answered only", () => {
    expect(classifyAnswered({ status: "answered" }, null)).toBe(true);
    expect(classifyAnswered({ status: "received" }, null)).toBe(false);
    expect(classifyAnswered({ status: "unanswered" }, null)).toBe(false);
    expect(classifyAnswered({ status: "drafted" }, null)).toBe(false);
    expect(classifyAnswered({ status: "posted" }, null)).toBe(false);
    expect(classifyAnswered({ status: "unposted" }, null)).toBe(false);
  });

  it("answers on a latest posted mark regardless of status", () => {
    expect(classifyAnswered({ status: "received" }, "posted")).toBe(true);
    expect(classifyAnswered({ status: "drafted" }, "posted")).toBe(true);
  });

  it("does not answer on an unposted latest mark", () => {
    expect(classifyAnswered({ status: "received" }, "unposted")).toBe(false);
    expect(classifyAnswered({ status: "answered" }, "unposted")).toBe(true); // status still answers
  });
});

describe("orderReviews (unanswered-first-v1)", () => {
  it("orders every rating 1–5 without the rating entering the comparator", () => {
    // Same timestamp, ascending seed ids; ratings deliberately descending.
    const items = [
      item("r-5", T2, false, 5),
      item("r-4", T2, false, 4),
      item("r-3", T2, false, 3),
      item("r-2", T2, false, 2),
      item("r-1", T2, false, 1),
    ];
    expect(ids(orderReviews(items, ORDERING_RULE_VERSION))).toEqual([
      "r-1",
      "r-2",
      "r-3",
      "r-4",
      "r-5",
    ]);
  });

  it("breaks equal timestamps by seedReviewId ascending", () => {
    const items = [item("c", T2), item("a", T2), item("b", T2)];
    expect(ids(orderReviews(items, ORDERING_RULE_VERSION))).toEqual(["a", "b", "c"]);
  });

  it("keeps equal ratings out of the decision entirely", () => {
    const items = [item("x", T2, false, 4), item("y", T2, false, 4), item("z", T1, false, 4)];
    expect(ids(orderReviews(items, ORDERING_RULE_VERSION))).toEqual(["z", "x", "y"]);
  });

  it("puts unanswered first, then oldest reviewedAt within each group", () => {
    const items = [
      item("answered-old", T1, true),
      item("unanswered-new", T2, false),
      item("answered-new", new Date("2026-11-09T00:00:00Z"), true),
      item("unanswered-old", T1, false),
    ];
    expect(ids(orderReviews(items, ORDERING_RULE_VERSION))).toEqual([
      "unanswered-old",
      "unanswered-new",
      "answered-old",
      "answered-new",
    ]);
  });

  it("places an answered fixture row last even when it is the oldest", () => {
    // Mirrors the fixture's synthetic-007 (answered, 2026-11-01).
    const items = [item("synthetic-007", T1, true), item("synthetic-001", T2, false)];
    expect(ids(orderReviews(items, ORDERING_RULE_VERSION))).toEqual([
      "synthetic-001",
      "synthetic-007",
    ]);
  });

  it("rejects an unapproved rule version (G9: never edit an old rule)", () => {
    expect(() => orderReviews([item("a", T1)], "unanswered-first-v0")).toThrow(
      UnknownRuleVersionError,
    );
    expect(() => orderReviews([item("a", T1)], "sentiment-score-v9")).toThrow(
      UnknownRuleVersionError,
    );
    expect(() => orderReviews([item("a", T1)], "")).toThrow(UnknownRuleVersionError);
  });

  it("does not mutate its input", () => {
    const items = [item("b", T2), item("a", T1)];
    const snapshot = ids(items);
    orderReviews(items, ORDERING_RULE_VERSION);
    expect(ids(items)).toEqual(snapshot);
  });
});

describe("ordering properties (X-ST2, §S7)", () => {
  it("produces identical output for any input permutation and is a total order", () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ reviewedAt: fc.date(), answered: fc.boolean() }), {
          minLength: 1,
          maxLength: 25,
        }),
        fc.array(fc.nat({ max: 1000 }), { minLength: 25, maxLength: 25 }),
        (base, noise) => {
          const items: OrderableItem[] = base.map((entry, index) => ({
            ...entry,
            seedReviewId: `rev-${String(index).padStart(3, "0")}`,
            rating: 3,
          }));
          const permutation = items.map((_, index) => index).sort((a, b) => noise[a] - noise[b]);
          const permuted = permutation.map((index) => items[index]);

          const fromOriginal = orderReviews(items, ORDERING_RULE_VERSION);
          const fromPermuted = orderReviews(permuted, ORDERING_RULE_VERSION);

          // Order independence: identical output for shuffled input.
          expect(ids(fromOriginal)).toEqual(ids(fromPermuted));
          // Totality: the output is a permutation of the input.
          expect(fromOriginal).toHaveLength(items.length);
          expect([...ids(fromOriginal)].sort()).toEqual([...ids(items)].sort());
          // Unanswered-first invariant holds in the output.
          let seenAnswered = false;
          for (const entry of fromOriginal) {
            if (entry.answered) seenAnswered = true;
            else expect(seenAnswered).toBe(false);
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});
