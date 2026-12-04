// Clock, ID source, pagination and G5 validation helper tests (prompt 16;
// 02-STANDARDS.md §S6 hard pagination cap; SPEC-LOCK G5 field bounds).
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { counterIds, uuidIds } from "@/lib/ids";
import { fixedClock, systemClock } from "@/lib/clock";
import { DEFAULT_PAGE_SIZE, PAGINATION_CAP, paginationParams } from "@/lib/pagination";
import {
  G5_LIMITS,
  ratingSchema,
  reviewTextSchema,
  seedReviewIdSchema,
  validate,
} from "@/lib/validation";

describe("injectable clock (S5)", () => {
  it("system clock returns real time", () => {
    // One captured Date, compared against bounds: two independent now()
    // calls can straddle a millisecond boundary and differ.
    const before = Date.now();
    const now = systemClock.now();
    const after = systemClock.nowMs();
    expect(now).toBeInstanceOf(Date);
    expect(now.getTime()).toBeGreaterThanOrEqual(before);
    expect(after).toBeGreaterThanOrEqual(now.getTime());
  });

  it("fixed clock is frozen for deterministic tests", () => {
    const frozen = new Date("2026-11-01T09:00:00Z");
    const clock = fixedClock(frozen);
    expect(clock.now()).toEqual(frozen);
    expect(clock.nowMs()).toBe(frozen.getTime());
  });
});

describe("injectable ID source", () => {
  it("uuid generator produces distinct RFC-4122-shaped ids", () => {
    const a = uuidIds.newId();
    const b = uuidIds.newId();
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a).not.toBe(b);
  });

  it("counter generator is deterministic for tests", () => {
    const ids = counterIds("review");
    expect(ids.newId()).toBe("review-1");
    expect(ids.newId()).toBe("review-2");
    expect(counterIds().newId()).toBe("id-1");
  });
});

describe("pagination with a hard cap (S6)", () => {
  it("defaults and clamps inside the cap", () => {
    expect(paginationParams({})).toEqual({ take: DEFAULT_PAGE_SIZE, skip: 0 });
    expect(paginationParams({ limit: 10, offset: 20 })).toEqual({ take: 10, skip: 20 });
    expect(paginationParams({ limit: PAGINATION_CAP })).toEqual({ take: PAGINATION_CAP, skip: 0 });
  });

  it("rejects anything above the hard cap instead of truncating", () => {
    expect(() => paginationParams({ limit: PAGINATION_CAP + 1 })).toThrow(z.ZodError);
    expect(() => paginationParams({ limit: 10_000 })).toThrow(z.ZodError);
  });

  it("rejects nonsensical values", () => {
    expect(() => paginationParams({ limit: 0 })).toThrow(z.ZodError);
    expect(() => paginationParams({ limit: 1.5 })).toThrow(z.ZodError);
    expect(() => paginationParams({ offset: -1 })).toThrow(z.ZodError);
    expect(() => paginationParams({ limit: "many" })).toThrow(z.ZodError);
  });
});

describe("G5 validation bounds (SPEC-LOCK G5)", () => {
  it("exposes the locked bounds", () => {
    expect(G5_LIMITS).toMatchObject({
      REVIEW_TEXT_MAX: 4000,
      AUTHOR_LABEL_MAX: 200,
      ID_MAX: 120,
      BUSINESS_NAME_MAX: 200,
      SEED_REVIEW_COUNT_MAX: 500,
      TEMPLATE_COUNT_MAX: 25,
    });
  });

  it("review text accepts the bound and rejects beyond it", () => {
    expect(validate(reviewTextSchema, "x".repeat(4000))).toHaveLength(4000);
    expect(() => validate(reviewTextSchema, "x".repeat(4001))).toThrow(z.ZodError);
    expect(() => validate(reviewTextSchema, "")).toThrow(z.ZodError);
  });

  it("IDs and ratings follow G5", () => {
    expect(validate(seedReviewIdSchema, "i".repeat(120))).toHaveLength(120);
    expect(() => validate(seedReviewIdSchema, "i".repeat(121))).toThrow(z.ZodError);
    expect(validate(ratingSchema, 1)).toBe(1);
    expect(validate(ratingSchema, 5)).toBe(5);
    expect(() => validate(ratingSchema, 0)).toThrow(z.ZodError);
    expect(() => validate(ratingSchema, 6)).toThrow(z.ZodError);
    expect(() => validate(ratingSchema, 3.5)).toThrow(z.ZodError);
  });

  it("validate returns the parsed value and throws the zod error for mapping", () => {
    const error = z.string().max(2).safeParse("longer").error;
    expect(error).toBeInstanceOf(z.ZodError);
    expect(() => validate(z.string().max(2), "longer")).toThrow(z.ZodError);
  });
});
