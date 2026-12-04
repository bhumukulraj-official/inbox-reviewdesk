// Gap-pass tests for the posted-mark error surface (prompt 50; G12,
// X-ST1 at the unit level). posted-rules.test.ts pins the constructor
// message (`Posted action rejected: <code>`); the fixed human sentence
// per code (`message_`) was never asserted. Every code in the type must
// map to exactly one approved sentence, and no sentence may vary with
// the rejected content — the messages are safe to show and to log.
import { describe, expect, it } from "vitest";

import { PostedValidationError, type PostedValidationErrorCode } from "@/domain/posted/rules";

// The approved sentences, written out independently of the implementation.
const SENTENCES: Record<PostedValidationErrorCode, string> = {
  confirmation_required: "Posted confirmation is required.",
  invalid_reference: "External reference is not valid optional text.",
  invalid_posted_at: "Posted date must be a real date, not in the future.",
  reason_required: "An unpost reason is required.",
};

const ALL_CODES = Object.keys(SENTENCES) as PostedValidationErrorCode[];

describe("PostedValidationError fixed sentences (G12)", () => {
  it("covers exactly the four posted-mark rejection codes", () => {
    // Exhaustiveness: the sentence table and the error type stay in step.
    expect(ALL_CODES).toHaveLength(4);
    expect(new Set(ALL_CODES).size).toBe(4);
  });

  it.each(ALL_CODES)("code %s exposes its approved sentence", (code) => {
    const error = new PostedValidationError(code);
    expect(error.message_).toBe(SENTENCES[code]);
    // The thrown message stays the code line — never the rejected content.
    expect(error.message).toBe(`Posted action rejected: ${code}`);
    expect(error.name).toBe("PostedValidationError");
    expect(error.code).toBe(code);
  });

  it("never varies a sentence with the rejected content", () => {
    // Two errors for the same code are indistinguishable in their text,
    // whatever the caller rejected (a long reference, a future date…).
    const first = new PostedValidationError("invalid_reference");
    const second = new PostedValidationError("invalid_reference");
    expect(first.message_).toBe(second.message_);
    expect(first.message).toBe(second.message);
    expect(`${first.message_}${first.message}`).not.toMatch(/\d{4,}/);
  });
});
