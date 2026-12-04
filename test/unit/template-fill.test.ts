// Template fill tests — RD-F3 (prompt 22). Pure function: only the
// approved variables (authorLabel, businessName — RD-01) are substituted;
// unknown placeholders, unapproved variable declarations, empty variables,
// rating mismatches and oversize results are typed errors with no output
// text. Synthetic data only.
import { describe, expect, it } from "vitest";

import {
  APPROVED_VARIABLES,
  fillTemplate,
  TemplateFillError,
  type FillTemplate,
} from "@/domain/template/fill";

function templateBody(
  body: string,
  variables: string[] = ["authorLabel", "businessName"],
): FillTemplate {
  return { rating: 3, version: 1, body, variables };
}

const REVIEW = { rating: 3, authorLabel: "Synthetic Fill Author" };
const BUSINESS = { name: "Synthetic Fill Business" };

describe("fillTemplate (RD-01: authorLabel + businessName only)", () => {
  it("approves exactly the two variables", () => {
    expect(APPROVED_VARIABLES).toEqual(["authorLabel", "businessName"]);
  });

  it("fills every rating 1–5 with its approved template", () => {
    for (const rating of [1, 2, 3, 4, 5] as const) {
      const filled = fillTemplate(
        { ...templateBody("Thanks {{authorLabel}} about {{businessName}}."), rating },
        { ...REVIEW, rating },
        BUSINESS,
      );
      expect(filled).toBe("Thanks Synthetic Fill Author about Synthetic Fill Business.");
    }
  });

  it("substitutes values exactly — unicode and markup pass through untouched", () => {
    const trickyAuthor = "café — 日本語 <script>alert(1)</script> 🎉";
    const filled = fillTemplate(
      templateBody("Reply to {{authorLabel}} at {{businessName}}."),
      { ...REVIEW, authorLabel: trickyAuthor },
      BUSINESS,
    );
    expect(filled).toBe(`Reply to ${trickyAuthor} at Synthetic Fill Business.`);
  });

  it("rejects an empty author label (RD-01: no partial draft)", () => {
    expect(() =>
      fillTemplate(templateBody("Hi {{authorLabel}}."), { ...REVIEW, authorLabel: "" }, BUSINESS),
    ).toThrow(TemplateFillError);
    try {
      fillTemplate(templateBody("Hi {{authorLabel}}."), { ...REVIEW, authorLabel: "" }, BUSINESS);
    } catch (error) {
      expect((error as TemplateFillError).code).toBe("empty_variable");
    }
  });

  it("rejects a whitespace-only author label and empty business name", () => {
    expect(() =>
      fillTemplate(
        templateBody("Hi {{authorLabel}}."),
        { ...REVIEW, authorLabel: "   " },
        BUSINESS,
      ),
    ).toThrow(TemplateFillError);
    expect(() => fillTemplate(templateBody("Hi {{authorLabel}}."), REVIEW, { name: "" })).toThrow(
      TemplateFillError,
    );
    try {
      fillTemplate(templateBody("Hi {{authorLabel}}."), REVIEW, { name: " " });
    } catch (error) {
      expect((error as TemplateFillError).code).toBe("empty_variable");
    }
  });

  it("rejects an unknown placeholder in the body", () => {
    try {
      fillTemplate(
        templateBody("Hi {{authorLabel}} — sentiment: {{sentiment}}."),
        REVIEW,
        BUSINESS,
      );
      expect.unreachable("should have thrown");
    } catch (error) {
      expect(error).toBeInstanceOf(TemplateFillError);
      expect((error as TemplateFillError).code).toBe("unknown_placeholder");
    }
  });

  it("rejects a declared variable outside the approved list", () => {
    expect(() =>
      fillTemplate(
        templateBody("Hi {{authorLabel}}.", ["authorLabel", "locationLabel"]),
        REVIEW,
        BUSINESS,
      ),
    ).toThrow(TemplateFillError);
    try {
      fillTemplate(
        templateBody("Hi {{authorLabel}}.", ["authorLabel", "locationLabel"]),
        REVIEW,
        BUSINESS,
      );
    } catch (error) {
      expect((error as TemplateFillError).code).toBe("unknown_variable");
    }
  });

  it("rejects a template whose rating does not match the review", () => {
    try {
      fillTemplate(templateBody("Hi {{authorLabel}}."), { ...REVIEW, rating: 5 }, BUSINESS);
    } catch (error) {
      expect((error as TemplateFillError).code).toBe("rating_mismatch");
    }
  });

  it("rejects an oversize filled result instead of truncating", () => {
    try {
      fillTemplate(templateBody("{{authorLabel}}".padEnd(4001, "x")), REVIEW, BUSINESS);
    } catch (error) {
      expect((error as TemplateFillError).code).toBe("oversize");
      return;
    }
    expect.unreachable("oversize body must be rejected");
  });

  it("error messages never carry review or reply text (G12)", () => {
    const secret = "Synthetic secret review fragment";
    try {
      fillTemplate(
        templateBody("{{authorLabel}} {{secretThing}}"),
        { ...REVIEW, authorLabel: secret },
        BUSINESS,
      );
    } catch (error) {
      expect((error as Error).message).not.toContain(secret);
    }
  });
});
