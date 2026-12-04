// Property-based gap-pass (prompt 50; 02-STANDARDS.md §S7). Two
// properties the approved library (fast-check) can prove, both with
// injected clocks/IDs and synthetic data only:
//
// 1. fillTemplate never emits an unapproved placeholder (RD-01/G7): any
//    body built only from approved variables fills completely, and any
//    body carrying a foreign placeholder is rejected whole — never
//    half-filled (template-fill.test.ts covers the single cases).
//
// 2. No sequence of posted-mark operations reaches an illegal state
//    (X-ST1 at the unit level): random legal and illegal attempts
//    through parseMarkPosted, parseUnpost and assertVersion never mutate
//    the model when rejected, and every accepted operation leaves a
//    consistent mark (posted flag, trimmed reason, version numbers).
import { describe, expect, it } from "vitest";
import fc from "fast-check";

import { fillTemplate, TemplateFillError } from "@/domain/template/fill";
import {
  parseMarkPosted,
  parseUnpost,
  PostedValidationError,
  type PostedValidationErrorCode,
} from "@/domain/posted/rules";
import { assertVersion, StaleVersionError } from "@/domain/reply/assert-version";

const NOW = new Date("2026-12-01T00:00:00Z");
const PAST = new Date("2026-11-15T09:00:00Z");
const PAST_ISO = "2026-11-15T09:00:00Z";
const FUTURE = new Date("2027-01-01T00:00:00Z");

// Non-empty-after-trim strings without brace syntax: the fill rejects
// empty variables, and a value carrying braces would make the "no
// placeholder survives" assertion unsound (braces in a value are stored
// text, escaped on render — not a placeholder the fill must resolve).
const label = fc
  .string({ minLength: 1, maxLength: 40 })
  .filter((value) => value.trim().length > 0 && !value.includes("{") && !value.includes("}"));

describe("fillTemplate never emits an unapproved placeholder (RD-01)", () => {
  it("fills any body of approved placeholders completely", () => {
    const bodyPart = fc.constantFrom(
      "{{authorLabel}}",
      "{{ businessName }}",
      "{{businessName}}",
      "Synthetic text. ",
      "— ",
      "\n",
    );
    fc.assert(
      fc.property(
        fc.array(bodyPart, { minLength: 1, maxLength: 8 }),
        label,
        label,
        (parts, author, business) => {
          const body = parts.join("");
          // An independent expectation: split/join per approved spelling,
          // not the implementation's regex replace.
          const expected = parts
            .map((part) =>
              part
                .split("{{authorLabel}}")
                .join(author)
                .split("{{ businessName }}")
                .join(business)
                .split("{{businessName}}")
                .join(business),
            )
            .join("");
          const filled = fillTemplate(
            { rating: 3, version: 1, body, variables: ["authorLabel", "businessName"] },
            { rating: 3, authorLabel: author },
            { name: business },
          );
          expect(filled).toBe(expected);
          // No placeholder syntax survives a successful fill.
          expect(filled.includes("{{")).toBe(false);
          expect(filled.includes("}}")).toBe(false);
        },
      ),
    );
  });

  it("rejects any body carrying a foreign placeholder, whole", () => {
    const foreign = fc.constantFrom("{{owner}}", "{{googleId}}", "{{ reviewText }}", "{{_x_}}");
    fc.assert(
      fc.property(foreign, label, (placeholder, author) => {
        const template = {
          rating: 3,
          version: 1,
          body: `Hello {{authorLabel}}, regarding ${placeholder}.`,
          variables: ["authorLabel"],
        };
        let error: unknown;
        try {
          fillTemplate(template, { rating: 3, authorLabel: author }, { name: "Synthetic Biz" });
        } catch (caught) {
          error = caught;
        }
        expect(error).toBeInstanceOf(TemplateFillError);
        expect((error as TemplateFillError).code).toBe("unknown_placeholder");
      }),
    );
  });
});

describe("posted-mark operation sequences never reach an illegal state (X-ST1)", () => {
  interface MarkModel {
    posted: boolean;
    /** Accepted mark ever seen — posted may only flip via an accepted mark. */
    everMarked: boolean;
    reason: string | null;
    version: number;
  }

  const confirmed = fc.oneof(
    fc.constant(true),
    fc.constant(false),
    fc.constant("true"),
    fc.constant(1),
    fc.constant(undefined),
  );
  const reference = fc.oneof(
    fc.constant(null),
    fc.constant("  "),
    fc.constant("x".repeat(201)),
    fc.constant("REF-1"),
    fc.string({ minLength: 1, maxLength: 30 }).filter((value) => value.trim().length > 0),
  );
  const postedAt = fc.oneof(
    fc.constant(null),
    fc.constant("not-a-date"),
    fc.constant(FUTURE),
    fc.constant(PAST),
    fc.constant(PAST_ISO),
  );
  const reason = fc.oneof(
    fc.constant(""),
    fc.constant("   "),
    fc.constant(null),
    fc.constant(undefined),
    fc.constant("Fixed on site"),
    fc.string({ minLength: 1, maxLength: 600 }).filter((value) => value.trim().length > 0),
  );
  const operation = fc.oneof(
    fc.record({
      kind: fc.constant("mark" as const),
      confirmed,
      externalReference: reference,
      postedAt,
    }),
    fc.record({ kind: fc.constant("unpost" as const), reason }),
    fc.record({
      kind: fc.constant("edit" as const),
      expected: fc.integer({ min: 1, max: 5 }),
      actual: fc.integer({ min: 1, max: 5 }),
    }),
  );

  it("rejects illegal operations without mutation and keeps accepted ones consistent", () => {
    const validCodes: ReadonlySet<PostedValidationErrorCode> = new Set([
      "confirmation_required",
      "invalid_reference",
      "invalid_posted_at",
      "reason_required",
    ]);
    fc.assert(
      fc.property(fc.array(operation, { minLength: 1, maxLength: 30 }), (operations) => {
        const model: MarkModel = { posted: false, everMarked: false, reason: null, version: 1 };
        for (const op of operations) {
          const before = { ...model };
          if (op.kind === "mark") {
            try {
              const validated = parseMarkPosted(
                {
                  confirmed: op.confirmed,
                  externalReference: op.externalReference,
                  postedAt: op.postedAt,
                },
                NOW,
              );
              // Accepted: the mark exists, posted, and its stored reference
              // is trimmed and bounded — never the raw input.
              model.posted = true;
              model.everMarked = true;
              if (validated.externalReference !== null) {
                expect(validated.externalReference).toBe(validated.externalReference.trim());
                expect(validated.externalReference.length).toBeLessThanOrEqual(200);
              }
              expect(validated.postedAt.getTime()).toBeLessThanOrEqual(NOW.getTime());
            } catch (error) {
              // Rejected: typed code, and the model is untouched.
              expect(error).toBeInstanceOf(PostedValidationError);
              expect(validCodes.has((error as PostedValidationError).code)).toBe(true);
              expect(model).toEqual(before);
            }
          } else if (op.kind === "unpost") {
            try {
              const validated = parseUnpost(op.reason);
              // Accepted: the stored reason is trimmed and non-empty.
              expect(validated.reason).toBe((op.reason as string).trim());
              expect(validated.reason.length).toBeGreaterThan(0);
              model.posted = false;
              model.reason = validated.reason;
            } catch (error) {
              expect(error).toBeInstanceOf(PostedValidationError);
              expect((error as PostedValidationError).code).toBe("reason_required");
              expect(model).toEqual(before);
            }
          } else {
            // The version guard: stale writes throw and change nothing.
            try {
              assertVersion(op.expected, op.actual);
              expect(op.expected).toBe(op.actual);
            } catch (error) {
              expect(error).toBeInstanceOf(StaleVersionError);
              const stale = error as StaleVersionError;
              expect(stale.expectedVersion).toBe(op.expected);
              expect(stale.actualVersion).toBe(op.actual);
              expect(stale.status).toBe(409);
              expect(model).toEqual(before);
            }
          }
          // State-machine invariants after every operation:
          // posted only ever follows an accepted mark…
          if (model.posted) expect(model.everMarked).toBe(true);
          // …and an unposted mark always carries a real reason.
          if (!model.posted && model.reason !== null) {
            expect(model.reason.trim().length).toBeGreaterThan(0);
          }
        }
      }),
    );
  });
});
