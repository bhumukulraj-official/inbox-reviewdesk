// Posted-mark validation tests — RD-F4 (prompt 23). Pure: the confirmation
// is a required typed field (exactly true), the optional external
// reference follows the approved rule (bounded optional text), the posted
// date is not in the future, and the unpost reason is non-empty and
// bounded. Synthetic data only.
import { describe, expect, it } from "vitest";

import { parseMarkPosted, parseUnpost, PostedValidationError } from "@/domain/posted/rules";

describe("parseMarkPosted (RD-04 confirmation, server-side)", () => {
  it("requires confirmed to be exactly true", () => {
    const base = { confirmed: true as const };
    expect(() => parseMarkPosted(base)).not.toThrow();
    for (const confirmed of [false, "true", 1, "yes"]) {
      expect(() => parseMarkPosted({ ...base, confirmed })).toThrow(PostedValidationError);
    }
    // Missing entirely: the field is required, not defaulted (cast: the
    // point of the test is that a missing flag must be rejected).
    expect(() => parseMarkPosted({} as unknown as { confirmed: unknown })).toThrow(
      PostedValidationError,
    );
    try {
      parseMarkPosted({ confirmed: "true" } as never);
    } catch (error) {
      expect((error as PostedValidationError).code).toBe("confirmation_required");
    }
  });

  it("accepts no reference and a bounded reference, trimming the stored value", () => {
    const without = parseMarkPosted({ confirmed: true });
    expect(without.externalReference).toBeNull();
    const withRef = parseMarkPosted({ confirmed: true, externalReference: "  Thread #42  " });
    expect(withRef.externalReference).toBe("Thread #42");
    expect(
      parseMarkPosted({ confirmed: true, externalReference: "x".repeat(200) }).externalReference,
    ).toBe("x".repeat(200));
  });

  it("rejects an oversize or whitespace-only reference", () => {
    expect(() => parseMarkPosted({ confirmed: true, externalReference: "x".repeat(201) })).toThrow(
      PostedValidationError,
    );
    expect(() => parseMarkPosted({ confirmed: true, externalReference: "   " })).toThrow(
      PostedValidationError,
    );
    try {
      parseMarkPosted({ confirmed: true, externalReference: "x".repeat(201) });
    } catch (error) {
      expect((error as PostedValidationError).code).toBe("invalid_reference");
    }
  });

  it("validates the posted date: not future, not invalid, defaults to now", () => {
    const past = new Date("2026-11-08T09:00:00Z");
    expect(parseMarkPosted({ confirmed: true, postedAt: past }, past).postedAt).toEqual(past);
    // Invalid date and future dates are rejected; now() is the default.
    expect(() => parseMarkPosted({ confirmed: true, postedAt: new Date("nope") }, past)).toThrow(
      PostedValidationError,
    );
    expect(() =>
      parseMarkPosted({ confirmed: true, postedAt: new Date("2030-01-01T00:00:00Z") }, past),
    ).toThrow(PostedValidationError);
    const now = new Date("2026-12-04T10:00:00Z");
    expect(parseMarkPosted({ confirmed: true }, now).postedAt).toEqual(now);
  });
});

describe("parseUnpost (reason required)", () => {
  it("requires a non-empty, bounded, trimmed reason", () => {
    expect(parseUnpost("  Wrong review  ").reason).toBe("Wrong review");
    expect(() => parseUnpost("")).toThrow(PostedValidationError);
    expect(() => parseUnpost("   ")).toThrow(PostedValidationError);
    expect(() => parseUnpost("r".repeat(501))).toThrow(PostedValidationError);
    try {
      parseUnpost("   ");
    } catch (error) {
      expect((error as PostedValidationError).code).toBe("reason_required");
    }
    expect(() => parseUnpost("r".repeat(501))).toThrow(PostedValidationError);
  });

  it("error messages never carry the rejected reason text (G12)", () => {
    const secret = "Synthetic secret reason fragment";
    try {
      parseUnpost(secret);
    } catch {
      /* no throw — valid reason */
    }
    try {
      parseUnpost(` ${secret}`);
    } catch {
      /* valid after trim */
    }
    try {
      parseUnpost(secret.repeat(30));
    } catch (error) {
      expect((error as Error).message).not.toContain(secret);
    }
  });
});
