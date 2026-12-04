// Validation helper over zod (the schema library named in _state/PLAN.md)
// with the SPEC-LOCK G5 bounds in one place. Feature prompts 20–23 validate
// every input through these schemas; failures throw z.ZodError, which
// lib/errors.ts maps to the 422 validation_failed envelope. Bounds mirror
// the database columns (migration 20261204010556_init) and the fixture
// schema in scripts/seed-dev.ts.
import { z } from "zod";

export const G5_LIMITS = {
  REVIEW_TEXT_MAX: 4000,
  AUTHOR_LABEL_MAX: 200,
  LOCATION_LABEL_MAX: 200,
  SOURCE_LABEL_MAX: 40,
  ID_MAX: 120,
  BUSINESS_NAME_MAX: 200,
  RATING_MIN: 1,
  RATING_MAX: 5,
  SEED_REVIEW_COUNT_MAX: 500,
  TEMPLATE_COUNT_MAX: 25,
} as const;

export const reviewTextSchema = z.string().min(1).max(G5_LIMITS.REVIEW_TEXT_MAX);
// Reply drafts share the review-text bound (ReplyDraft.text VarChar(4000));
// saved edits are stored exactly as submitted — bounded, never truncated.
export const replyTextSchema = z.string().min(1).max(G5_LIMITS.REVIEW_TEXT_MAX);
export const authorLabelSchema = z.string().min(1).max(G5_LIMITS.AUTHOR_LABEL_MAX);
export const locationLabelSchema = z.string().min(1).max(G5_LIMITS.LOCATION_LABEL_MAX);
export const sourceLabelSchema = z.string().min(1).max(G5_LIMITS.SOURCE_LABEL_MAX);
export const seedReviewIdSchema = z.string().min(1).max(G5_LIMITS.ID_MAX);
export const businessNameSchema = z.string().min(1).max(G5_LIMITS.BUSINESS_NAME_MAX);
export const ratingSchema = z.number().int().min(G5_LIMITS.RATING_MIN).max(G5_LIMITS.RATING_MAX);
export const seedReviewCountSchema = z.number().int().min(1).max(G5_LIMITS.SEED_REVIEW_COUNT_MAX);
export const templateCountSchema = z.number().int().min(1).max(G5_LIMITS.TEMPLATE_COUNT_MAX);

/** Parse-or-throw: returns the validated value, raises z.ZodError otherwise. */
export function validate<T>(schema: z.ZodType<T>, data: unknown): T {
  return schema.parse(data);
}
