import { describe, expect, it } from "vitest";

import { parseEnv } from "@/lib/env";

// Synthetic values only — no real credentials, no review or reply text (G12).
const base = {
  DATABASE_URL: "postgresql://user:pass@127.0.0.1:5432/reviewdesk_test",
  SESSION_SECRET: "s".repeat(64),
};

describe("env validation (02-STANDARDS.md §S5, prompt 12)", () => {
  it("rejects a missing DATABASE_URL with a clear message", () => {
    expect(() => parseEnv({ SESSION_SECRET: base.SESSION_SECRET })).toThrow(/DATABASE_URL/);
  });

  it("rejects a missing SESSION_SECRET with a clear message", () => {
    expect(() => parseEnv({ DATABASE_URL: base.DATABASE_URL })).toThrow(/SESSION_SECRET/);
  });

  it("rejects a DATABASE_URL that is not postgresql://", () => {
    expect(() => parseEnv({ ...base, DATABASE_URL: "mysql://user@host/db" })).toThrow(
      /DATABASE_URL/,
    );
  });

  it("rejects a SESSION_SECRET shorter than 32 characters", () => {
    expect(() => parseEnv({ ...base, SESSION_SECRET: "short" })).toThrow(/SESSION_SECRET/);
  });

  it("applies approved defaults for rule-version labels (SPEC-LOCK G9)", () => {
    const env = parseEnv(base);
    expect(env.POSTED_CONFIRMATION_REQUIRED).toBe("true");
    expect(env.SEED_FIXTURE_LABEL).toBe("synthetic");
    expect(env.EMPTY_VARIABLE_POLICY).toBe("reject");
    expect(env.UNANSWERED_FIRST_RULE).toBe("unanswered-first-v1");
    expect(env.REPLY_VERSION_LIMIT).toBe(10);
  });

  it("error messages never echo secret values", () => {
    try {
      parseEnv({ DATABASE_URL: "nope://x" });
      expect.unreachable("parseEnv should throw");
    } catch (error) {
      expect(String(error)).not.toContain(base.SESSION_SECRET);
    }
  });
});
