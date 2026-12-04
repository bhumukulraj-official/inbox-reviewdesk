// Logger + redaction tests (prompt 16; X-SEC2; 02-STANDARDS.md §S1 logging,
// §S5 observability). The mandated check: feed a sample review and reply to
// a log call and assert neither string appears in captured output. Synthetic
// data only.
import { afterEach, describe, expect, it, vi } from "vitest";

import { createLogger } from "@/lib/logger";

const SAMPLE_REVIEW = "Synthetic review text about a poor visit, never logged.";
const SAMPLE_REPLY = "Synthetic operator reply body, never logged.";
const SAMPLE_AUTHOR = "Synthetic Reviewer Label";
const SECRET = "unit-test-session-secret-value-0123456789";

let written: string[] = [];
let spy: ReturnType<typeof vi.spyOn> | undefined;

function captureStdout(): void {
  written = [];
  spy = vi.spyOn(process.stdout, "write").mockImplementation((chunk: string | Uint8Array) => {
    written.push(String(chunk));
    return true;
  });
}

function lastLine(): Record<string, unknown> {
  expect(written.length).toBeGreaterThan(0);
  const raw = written[written.length - 1] as string;
  return JSON.parse(raw.trimEnd()) as Record<string, unknown>;
}

afterEach(() => {
  spy?.mockRestore();
  spy = undefined;
  delete process.env.SESSION_SECRET;
  delete process.env.LOG_LEVEL;
});

describe("structured logger (S5)", () => {
  it("writes JSON lines with level, timestamp, requestId and code", () => {
    captureStdout();
    const logger = createLogger({ requestId: "req-test-1" });
    logger.info("login_failed", { attempt: 1 });
    const line = lastLine();
    expect(line.level).toBe("info");
    expect(line.requestId).toBe("req-test-1");
    expect(line.code).toBe("login_failed");
    expect(line.attempt).toBe(1);
    expect(typeof line.timestamp).toBe("string");
    expect(Number.isNaN(Date.parse(line.timestamp as string))).toBe(false);
  });

  it("filters below the configured level", () => {
    captureStdout();
    const logger = createLogger({ level: "warn", requestId: "req-test-2" });
    logger.debug("quiet_debug", {});
    logger.info("quiet_info", {});
    expect(written).toHaveLength(0);
    logger.warn("loud_warn", {});
    expect(written).toHaveLength(1);
    expect(lastLine().code).toBe("loud_warn");
  });

  it("defaults its level from LOG_LEVEL", () => {
    process.env.LOG_LEVEL = "error";
    captureStdout();
    const logger = createLogger({ requestId: "req-test-3" });
    logger.info("should_not_appear", {});
    expect(written).toHaveLength(0);
    logger.error("should_appear", {});
    expect(written).toHaveLength(1);
  });
});

describe("redaction (X-SEC2)", () => {
  it("drops sensitive keys at any depth — sample review and reply never appear", () => {
    captureStdout();
    const logger = createLogger({ requestId: "req-test-4" });
    logger.error("access_denied", {
      text: SAMPLE_REVIEW,
      body: SAMPLE_REPLY,
      reply: SAMPLE_REPLY,
      authorLabel: SAMPLE_AUTHOR,
      externalReference: "ext-ref-42",
      password: "not-logged",
      session: "not-logged",
      cookie: "not-logged",
      authorization: "Bearer not-logged",
      nested: {
        deep: { Text: SAMPLE_REVIEW, authorLabel: SAMPLE_AUTHOR },
        keep: { attempt: 2 },
      },
    });
    const raw = written.join("");
    expect(raw).not.toContain(SAMPLE_REVIEW);
    expect(raw).not.toContain(SAMPLE_REPLY);
    expect(raw).not.toContain(SAMPLE_AUTHOR);
    expect(raw).not.toContain("ext-ref-42");
    expect(raw).not.toContain("Bearer not-logged");
    // Safe keys survive; the line still parses.
    const line = lastLine();
    expect((line.nested as { keep: { attempt: number } }).keep.attempt).toBe(2);
  });

  it("masks env secret values embedded in strings", () => {
    process.env.SESSION_SECRET = SECRET;
    captureStdout();
    const logger = createLogger({ requestId: "req-test-5" });
    logger.warn("startup_note", { note: `config check failed for ${SECRET} — see ops` });
    const raw = written.join("");
    expect(raw).not.toContain(SECRET);
    expect(raw).toContain("[redacted]");
  });

  it("accepts an explicit secrets list", () => {
    captureStdout();
    const logger = createLogger({
      requestId: "req-test-6",
      secrets: ["explicit-secret-value-xyz"],
    });
    logger.warn("note", { detail: "leaked explicit-secret-value-xyz here" });
    const raw = written.join("");
    expect(raw).not.toContain("explicit-secret-value-xyz");
    expect(raw).toContain("[redacted]");
  });

  it("survives circular meta without throwing", () => {
    captureStdout();
    const logger = createLogger({ requestId: "req-test-7" });
    const meta: Record<string, unknown> = { attempt: 1 };
    meta.self = meta;
    expect(() => logger.info("circular", meta)).not.toThrow();
    expect(written.join("")).toContain("[circular]");
  });
});
