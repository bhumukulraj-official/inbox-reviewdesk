// Gap-pass tests for parseSeedFixture's error-message mapping (prompt 50;
// G12, X-ST2). seed-parse.test.ts covers bounds, duplicates, unknown keys
// and labels; the `invalid_format` mapping for a malformed `reviewedAt`
// datetime was never exercised (coverage: seed/parse.ts lines 74–75).
// The message must name the path and the rule and never echo the received
// value. Synthetic data only.
import { describe, expect, it } from "vitest";

import { parseSeedFixture } from "@/domain/seed/parse";

const OPTIONS = { maxReviews: 500 };

// A minimal valid fixture; every review carries an ISO-8601 datetime with
// an offset, as the schema requires (z.iso.datetime({ offset: true })).
function validFixture(reviewedAt: unknown): Record<string, unknown> {
  return {
    label: "synthetic",
    seedVersion: 1,
    business: { name: "Synthetic Format Business" },
    location: "Synthetic Format Location",
    templates: [],
    reviews: [
      {
        seedReviewId: "format-001",
        rating: 5,
        authorLabel: "Synthetic Format Author",
        text: "Synthetic text for the format check.",
        reviewedAt,
      },
    ],
  };
}

describe("parseSeedFixture format errors (G12)", () => {
  it("accepts the approved offset datetime and rejects a malformed one by rule", () => {
    const ok = parseSeedFixture(validFixture("2026-11-02T10:00:00Z"), OPTIONS);
    expect(ok.ok).toBe(true);

    const bad = parseSeedFixture(validFixture("02/11/2026 lunchtime"), OPTIONS);
    expect(bad.ok).toBe(false);
    if (bad.ok) return;
    expect(bad.errors).toContain("reviews[0].reviewedAt: has an invalid format");
  });

  it("rejects a datetime without the required offset by the same rule", () => {
    const bad = parseSeedFixture(validFixture("2026-11-02T10:00:00"), OPTIONS);
    expect(bad.ok).toBe(false);
    if (bad.ok) return;
    expect(bad.errors.some((message) => message.includes("has an invalid format"))).toBe(true);
  });

  it("never echoes the malformed value into the error message (G12)", () => {
    const secret = "02/11/2026 lunchtime";
    const bad = parseSeedFixture(validFixture(secret), OPTIONS);
    expect(bad.ok).toBe(false);
    if (bad.ok) return;
    for (const message of bad.errors) {
      expect(message).not.toContain(secret);
      expect(message).not.toContain("lunchtime");
    }
  });
});
