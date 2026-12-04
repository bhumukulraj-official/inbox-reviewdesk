// Template fill (prompt 22; F3; RD-01/G7). Pure: substitutes only the
// approved variables (authorLabel, businessName). Templates arrive only
// from the approved fixture — there is no template editing UI (G7) and no
// generated or paraphrased text (SCOPE.md). Typed errors carry a code and
// never any template, review or reply content (G12).
import { G5_LIMITS } from "@/lib/validation";

export const APPROVED_VARIABLES = ["authorLabel", "businessName"] as const;
export type ApprovedVariable = (typeof APPROVED_VARIABLES)[number];

export interface FillTemplate {
  rating: number;
  version: number;
  body: string;
  variables: readonly string[];
}

export type TemplateFillErrorCode =
  "unknown_placeholder" | "unknown_variable" | "empty_variable" | "rating_mismatch" | "oversize";

export class TemplateFillError extends Error {
  readonly code: TemplateFillErrorCode;

  constructor(code: TemplateFillErrorCode) {
    // The code only — never the offending content (G12).
    super(`Template fill rejected: ${code}`);
    this.name = "TemplateFillError";
    this.code = code;
  }
}

const PLACEHOLDER = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;

export function fillTemplate(
  template: FillTemplate,
  review: { rating: number; authorLabel: string },
  business: { name: string },
): string {
  // The template must be the one approved for this review's rating.
  if (template.rating !== review.rating) throw new TemplateFillError("rating_mismatch");

  const approved = new Set<string>(APPROVED_VARIABLES);
  const values: Record<string, string> = {
    authorLabel: review.authorLabel,
    businessName: business.name,
  };

  // Declared variables must be approved (no extra mail-merge fields) and
  // must carry a value: an empty variable rejects the fill (RD-01).
  for (const declared of template.variables) {
    if (!approved.has(declared)) throw new TemplateFillError("unknown_variable");
    if ((values[declared] ?? "").trim().length === 0) {
      throw new TemplateFillError("empty_variable");
    }
  }

  // Every placeholder in the body must be an approved variable.
  for (const match of template.body.matchAll(PLACEHOLDER)) {
    if (!approved.has(match[1])) throw new TemplateFillError("unknown_placeholder");
  }

  const filled = template.body.replace(PLACEHOLDER, (_match, name: string) => values[name]);
  // Bounded length, never silently truncated: oversize is a typed error.
  if (filled.length > G5_LIMITS.REVIEW_TEXT_MAX) throw new TemplateFillError("oversize");
  return filled;
}
