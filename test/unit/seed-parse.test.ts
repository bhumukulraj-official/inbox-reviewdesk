// Seed fixture parser tests — RD-F1 (prompt 20). The parser is the pure
// allow-list boundary: unknown keys, duplicate IDs, out-of-range ratings,
// oversize fields and over-cap counts are all rejected, and the field
// errors never contain review text (G12). Synthetic data only.
import { describe, expect, it } from "vitest";

import { parseSeedFixture } from "@/domain/seed/parse";

const SAMPLE_REVIEW_TEXT =
  "Synthetic review body about a poor visit that must never appear in parser errors.";
const SAMPLE_AUTHOR = "Synthetic Parser Test Author";

const OPTIONS = { maxReviews: 500 };

function validFixture(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    label: "synthetic",
    purpose: "SYNTHETIC parser-test fixture.",
    seedVersion: 1,
    business: { name: "Synthetic Parse Business" },
    location: "Synthetic Parse Location",
    templates: [
      {
        rating: 5,
        version: 1,
        body: "Thank you, {{authorLabel}} — we hope to welcome you back to {{businessName}}.",
        variables: ["authorLabel", "businessName"],
        approvedBy: "synthetic-fixture",
      },
    ],
    reviews: [
      {
        seedReviewId: "parse-001",
        rating: 5,
        authorLabel: "Synthetic Author A",
        text: "Wonderful visit.",
        reviewedAt: "2026-11-02T10:00:00Z",
      },
      {
        seedReviewId: "parse-002",
        rating: 1,
        authorLabel: "Synthetic Author B",
        text: "Disappointing.",
        reviewedAt: "2026-11-03T10:00:00Z",
        status: "answered",
      },
    ],
    ...overrides,
  };
}

function reviewWithText(text: string): Record<string, unknown> {
  return {
    seedReviewId: "parse-003",
    rating: 3,
    authorLabel: SAMPLE_AUTHOR,
    text,
    reviewedAt: "2026-11-04T10:00:00Z",
  };
}

describe("parseSeedFixture (RD-F1)", () => {
  it("accepts the approved fixture shape", () => {
    const result = parseSeedFixture(validFixture(), OPTIONS);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.fixture.reviews).toHaveLength(2);
      expect(result.fixture.label).toBe("synthetic");
    }
  });

  it("rejects ratings outside 1–5", () => {
    for (const rating of [0, 6, 3.5]) {
      const result = parseSeedFixture(
        validFixture({
          reviews: [{ ...(validFixture().reviews as Array<Record<string, unknown>>)[0], rating }],
        }),
        OPTIONS,
      );
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.join(" ")).toMatch(/rating/i);
      }
    }
  });

  it("rejects duplicate seedReviewId", () => {
    const reviews = validFixture().reviews as Array<Record<string, unknown>>;
    const result = parseSeedFixture(
      validFixture({
        reviews: [reviews[0], { ...reviews[1], seedReviewId: reviews[0].seedReviewId }],
      }),
      OPTIONS,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.join(" ")).toMatch(/duplicate/i);
    }
  });

  it("rejects unknown keys at every level — including a reply field", () => {
    const withReply = validFixture({
      reviews: [
        {
          ...(validFixture().reviews as Array<Record<string, unknown>>)[0],
          reply: "Synthetic reply text that has no column in the data model.",
        },
      ],
    });
    const result = parseSeedFixture(withReply, OPTIONS);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.join(" ")).toMatch(/unknown/i);
      // The reply content itself never appears in the errors (G12).
      expect(result.errors.join(" ")).not.toContain("Synthetic reply text");
    }
    const withTopLevel = parseSeedFixture(validFixture({ googleListingId: "abc" }), OPTIONS);
    expect(withTopLevel.ok).toBe(false);
    const withBusiness = parseSeedFixture(
      validFixture({ business: { name: "X", url: "https://example.com" } }),
      OPTIONS,
    );
    expect(withBusiness.ok).toBe(false);
  });

  it("rejects a label that is not synthetic or client-approved (never live Google)", () => {
    const result = parseSeedFixture(validFixture({ label: "google-live" }), OPTIONS);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(" ")).toMatch(/label/i);
  });

  it("rejects oversize text, author labels and IDs", () => {
    const oversizeText = parseSeedFixture(
      validFixture({ reviews: [reviewWithText("x".repeat(4001))] }),
      OPTIONS,
    );
    expect(oversizeText.ok).toBe(false);
    const oversizeAuthor = parseSeedFixture(
      validFixture({
        reviews: [{ ...reviewWithText("ok"), authorLabel: "a".repeat(201) }],
      }),
      OPTIONS,
    );
    expect(oversizeAuthor.ok).toBe(false);
    const oversizeId = parseSeedFixture(
      validFixture({ reviews: [{ ...reviewWithText("ok"), seedReviewId: "i".repeat(121) }] }),
      OPTIONS,
    );
    expect(oversizeId.ok).toBe(false);
  });

  it("rejects more reviews than the configured cap", () => {
    const result = parseSeedFixture(validFixture(), { maxReviews: 1 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(" ")).toMatch(/maximum|cap/i);
  });

  it("rejects duplicate template rating+version pairs", () => {
    const result = parseSeedFixture(
      validFixture({
        templates: [
          { rating: 5, version: 1, body: "a", variables: [], approvedBy: "x" },
          { rating: 5, version: 1, body: "b", variables: [], approvedBy: "x" },
        ],
      }),
      OPTIONS,
    );
    expect(result.ok).toBe(false);
  });

  it("error messages never contain review or author text (G12)", () => {
    const result = parseSeedFixture(
      validFixture({
        reviews: [
          reviewWithText(`${SAMPLE_REVIEW_TEXT} ${"x".repeat(4000)}`),
          { ...reviewWithText("second"), authorLabel: SAMPLE_AUTHOR, seedReviewId: "parse-001" },
        ],
      }),
      OPTIONS,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const joined = result.errors.join(" ");
      expect(joined).not.toContain(SAMPLE_REVIEW_TEXT);
      expect(joined).not.toContain(SAMPLE_AUTHOR);
      expect(joined.length).toBeGreaterThan(0);
      // Every error carries a field path for the UI to display.
      expect(joined).toMatch(/reviews\[\d+\]/);
    }
  });

  it("keeps markup and unicode review text unchanged (stored exactly, escaped on render)", () => {
    const tricky = "<script>alert(1)</script> café — 日本語 🎉";
    const result = parseSeedFixture(validFixture({ reviews: [reviewWithText(tricky)] }), OPTIONS);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.fixture.reviews[0].text).toBe(tricky);
    }
  });
});
