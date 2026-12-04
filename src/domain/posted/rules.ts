// Posted-mark input validation (prompt 23; F4; RD-04, ADR-004,
// G6). Pure and total: every rejected input throws a typed
// PostedValidationError whose message carries the code only — never the
// reference or reason text (G12). The confirmation is a required typed
// field (z.literal(true)): a dialog checkbox alone never authorises the
// write (02-STANDARDS.md §S1 — server-side confirmation).
import { z } from "zod";

export const EXTERNAL_REFERENCE_MAX = 200; // PostedMark.externalReference VarChar(200)
export const REASON_MAX = 500; // PostedMark.reason VarChar(500)

export type PostedValidationErrorCode =
  "confirmation_required" | "invalid_reference" | "invalid_posted_at" | "reason_required";

const CODES = {
  confirmation_required: "Posted confirmation is required.",
  invalid_reference: "External reference is not valid optional text.",
  invalid_posted_at: "Posted date must be a real date, not in the future.",
  reason_required: "An unpost reason is required.",
} as const satisfies Record<PostedValidationErrorCode, string>;

export class PostedValidationError extends Error {
  readonly code: PostedValidationErrorCode;

  constructor(code: PostedValidationErrorCode) {
    // The code and a fixed sentence only — never the rejected content (G12).
    super(`Posted action rejected: ${code}`);
    this.name = "PostedValidationError";
    this.code = code;
  }

  get message_(): string {
    return CODES[this.code];
  }
}

export interface MarkPostedInput {
  confirmed: unknown;
  externalReference?: string | null;
  postedAt?: Date | string | null;
}

export interface ValidatedMarkPosted {
  externalReference: string | null;
  postedAt: Date;
}

const TRUE_LITERAL = z.literal(true, {
  error: "confirmation_required",
});

export function parseMarkPosted(
  input: MarkPostedInput,
  now: Date = new Date(),
): ValidatedMarkPosted {
  // Required typed field — absent, false or truthy junk all fail.
  const result = TRUE_LITERAL.safeParse(input.confirmed);
  if (!result.success) throw new PostedValidationError("confirmation_required");

  // Optional external reference: bounded optional text (RD-04 approved
  // rule), stored trimmed; whitespace-only counts as absent → rejected.
  let externalReference: string | null = null;
  if (input.externalReference !== undefined && input.externalReference !== null) {
    const trimmed = input.externalReference.trim();
    if (trimmed.length === 0 || trimmed.length > EXTERNAL_REFERENCE_MAX) {
      throw new PostedValidationError("invalid_reference");
    }
    externalReference = trimmed;
  }

  // Posted date: a real, non-future instant; defaults to now (server
  // clock — the browser clock never decides evidence).
  let postedAt = now;
  if (input.postedAt !== undefined && input.postedAt !== null) {
    const date = input.postedAt instanceof Date ? input.postedAt : new Date(input.postedAt);
    if (Number.isNaN(date.getTime()) || date.getTime() > now.getTime()) {
      throw new PostedValidationError("invalid_posted_at");
    }
    postedAt = date;
  }

  return { externalReference, postedAt };
}

export interface ValidatedUnpost {
  reason: string;
}

export function parseUnpost(reason: string | null | undefined): ValidatedUnpost {
  // Unposting requires a non-empty bounded reason (RD-04).
  const trimmed = (reason ?? "").trim();
  if (trimmed.length === 0 || trimmed.length > REASON_MAX) {
    throw new PostedValidationError("reason_required");
  }
  return { reason: trimmed };
}
