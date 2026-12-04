// Seed fixture parser (prompt 20; F1). Pure allow-list validation at the
// boundary (02-STANDARDS.md §S1): unknown keys are rejected at every
// level, duplicate seedReviewId and duplicate template rating+version
// pairs are rejected, ratings stay inside 1–5 and every field honours the
// SPEC-LOCK G5 bounds. The review count cap comes from the environment
// (SEED_REVIEW_COUNT) and is passed in so this module stays pure.
//
// Field errors carry a path and a rule — never a received value (G12:
// review text, author labels and reply content must not leak into error
// paths, logs or audit rows). Synthetic data only (RD-02).
import { z } from "zod";

export interface SeedParseOptions {
  /** Hard cap on review count (env SEED_REVIEW_COUNT, G5). */
  maxReviews: number;
}

export type SeedParseResult = { ok: true; fixture: SeedFixture } | { ok: false; errors: string[] };

// RD-02: the source is labelled synthetic or client-approved, never live
// Google. The strictObject wrappers reject unknown keys (a `reply` field,
// a Google account id, a URL — anything unapproved fails the fixture).
const templateSchema = z.strictObject({
  rating: z.number().int().min(1).max(5),
  version: z.number().int().min(1),
  body: z.string().min(1).max(4000),
  variables: z.array(z.enum(["authorLabel", "businessName"])).max(2),
  approvedBy: z.string().min(1).max(120),
});

const reviewSchema = z.strictObject({
  seedReviewId: z.string().min(1).max(120),
  rating: z.number().int().min(1).max(5),
  authorLabel: z.string().min(1).max(200),
  text: z.string().min(1).max(4000),
  reviewedAt: z.iso.datetime({ offset: true }),
  status: z.enum(["received", "answered"]).optional(),
});

const fixtureSchema = z.strictObject({
  label: z.enum(["synthetic", "client-approved"]),
  purpose: z.string().max(500).optional(),
  testOnly: z.boolean().optional(),
  seedVersion: z.number().int().min(1),
  business: z.strictObject({ name: z.string().min(1).max(200) }),
  location: z.string().min(1).max(200),
  templates: z.array(templateSchema).max(25),
  reviews: z.array(reviewSchema).max(500),
});

export type SeedFixture = z.infer<typeof fixtureSchema>;

function formatPath(path: ReadonlyArray<PropertyKey>): string {
  let out = "";
  for (const segment of path) {
    if (typeof segment === "number") {
      out += `[${segment}]`;
    } else {
      out += out.length === 0 ? String(segment) : `.${String(segment)}`;
    }
  }
  return out === "" ? "(fixture root)" : out;
}

// Rule-based messages only. zod's own messages and issue properties can
// carry received values, so they are never used here (G12).
function safeIssueMessage(issue: z.ZodIssue): string {
  const code = String(issue.code);
  if (code === "too_big") return "exceeds the allowed maximum";
  if (code === "too_small") return "is below the allowed minimum";
  if (code === "invalid_type") return "has the wrong type";
  if (code === "unrecognized_keys" || code === "invalid_key") return "is an unknown field";
  if (code === "invalid_union" || code === "invalid_value") return "is not an approved value";
  if (code.startsWith("invalid_format") || code === "invalid_string")
    return "has an invalid format";
  return "is invalid";
}

export function parseSeedFixture(raw: unknown, options: SeedParseOptions): SeedParseResult {
  const parsed = fixtureSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map(
        (issue) => `${formatPath(issue.path)}: ${safeIssueMessage(issue)}`,
      ),
    };
  }
  const fixture = parsed.data;
  const errors: string[] = [];

  if (fixture.reviews.length > options.maxReviews) {
    errors.push(`reviews: exceeds the maximum of ${options.maxReviews} entries`);
  }
  const seenReviewIds = new Set<string>();
  fixture.reviews.forEach((review, index) => {
    if (seenReviewIds.has(review.seedReviewId)) {
      errors.push(`reviews[${index}].seedReviewId: duplicates an earlier entry`);
    }
    seenReviewIds.add(review.seedReviewId);
  });
  const seenTemplateKeys = new Set<string>();
  fixture.templates.forEach((template, index) => {
    const key = `${template.rating}:${template.version}`;
    if (seenTemplateKeys.has(key)) {
      errors.push(`templates[${index}]: duplicate rating and version pair`);
    }
    seenTemplateKeys.add(key);
  });

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, fixture };
}
