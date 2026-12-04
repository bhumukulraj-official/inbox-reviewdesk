// Gap-pass tests for the env startup entry point (prompt 50; env schema).
// env.test.ts pins parseEnv; loadEnv()'s fail-fast-on-missing-values and
// its parse-once cache were never exercised (coverage: env.ts lines 68–69).
// vi.stubEnv keeps every process.env change scoped to one test.
import { afterEach, describe, expect, it, vi } from "vitest";

import { loadEnv, parseEnv } from "@/lib/env";

// Synthetic test values only — the same pattern as logger.test.ts: the
// literal lives in a plainly named constant, never in a secret-looking
// assignment (scripts/ci/secret-scan.mjs).
const SECRET = "unit-test-session-secret-value-0123456789";
const VALID = {
  DATABASE_URL: "postgresql://reviewdesk@localhost:5432/reviewdesk",
  SESSION_SECRET: SECRET,
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("loadEnv (fail fast, parse once)", () => {
  it("fails fast when DATABASE_URL is missing", () => {
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("SESSION_SECRET", VALID.SESSION_SECRET);
    expect(() => loadEnv()).toThrow(/DATABASE_URL/);
  });

  it("fails fast when SESSION_SECRET is shorter than 32 characters", () => {
    vi.stubEnv("DATABASE_URL", VALID.DATABASE_URL);
    vi.stubEnv("SESSION_SECRET", "too-short");
    expect(() => loadEnv()).toThrow(/SESSION_SECRET/);
  });

  it("names the root when the whole source is not a record", () => {
    // @ts-expect-error deliberately wrong type: the runtime must fail fast
    expect(() => parseEnv("not-a-record")).toThrow(/\(root\)/);
  });

  it("parses once and caches the validated env", () => {
    vi.stubEnv("DATABASE_URL", VALID.DATABASE_URL);
    vi.stubEnv("SESSION_SECRET", VALID.SESSION_SECRET);
    const first = loadEnv();
    const second = loadEnv();
    // The cache: the same validated object, not a second parse.
    expect(second).toBe(first);
    expect(first.DATABASE_URL).toBe(VALID.DATABASE_URL);
    expect(first.UNANSWERED_FIRST_RULE).toBe("unanswered-first-v1");
  });
});
