// Gap-pass tests for the logger redaction layer (prompt 50; X-SEC2).
// logger.test.ts covers key dropping, secret masking, levels and circular
// meta; the Date and Error value branches of redact() were never
// exercised (coverage: logger.ts lines 85 and 88). A Date must log as an
// ISO string; an Error must log as { name, message } with the message
// masked — never a stack, never the raw message. Synthetic data only.
import { afterEach, describe, expect, it, vi } from "vitest";

import { createLogger } from "@/lib/logger";

const SECRET = "unit-test-value-secret-0123456789abcdef";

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
});

describe("logger value redaction (X-SEC2)", () => {
  it("logs a Date value as an ISO string, not an empty object", () => {
    captureStdout();
    const logger = createLogger({ level: "debug" });
    logger.info("value_dates", { reviewedAt: new Date("2026-11-01T08:00:00Z") });
    const line = lastLine();
    // Without the Date branch the value would collapse to {} (its own
    // properties are non-enumerable) and the ISO string would be absent.
    expect(line.reviewedAt).toBe("2026-11-01T08:00:00.000Z");
  });

  it("logs an Error as name and masked message only — never a stack", () => {
    captureStdout();
    const logger = createLogger({ level: "debug", secrets: [SECRET] });
    const error = new Error(`seed import failed while reading ${SECRET} from disk`);
    logger.error("value_error", { error });
    const line = lastLine();
    const logged = line.error as { name?: string; message?: string; stack?: string };
    expect(logged.name).toBe("Error");
    expect(logged.message).toContain("[redacted]");
    expect(JSON.stringify(logged.message)).not.toContain(SECRET);
    expect(logged.stack).toBeUndefined();
    expect(JSON.stringify(line)).not.toContain("stack");
  });

  it("stops at the depth cap with a [circular] marker instead of recursing forever", () => {
    captureStdout();
    const logger = createLogger({ level: "info" });
    // 15 nested levels — past the MAX_DEPTH cap of 12.
    let deep: Record<string, unknown> = { leaf: "synthetic" };
    for (let index = 0; index < 15; index += 1) {
      deep = { level: deep };
    }
    logger.info("value_deep", { deep });
    const raw = written[written.length - 1] as string;
    expect(raw).toContain("[circular]");
  });

  it("ignores empty entries in an explicit secrets list", () => {
    captureStdout();
    const logger = createLogger({ level: "info", secrets: ["", "  "] });
    logger.info("value_empty_secret", { note: "synthetic note stays" });
    const raw = written[written.length - 1] as string;
    expect(raw).toContain("synthetic note stays");
    expect(raw).not.toContain("[redacted]");
  });

  it("keeps nested Dates and Errors inside arrays redacted the same way", () => {
    captureStdout();
    const logger = createLogger({ level: "info" });
    logger.info("value_nested", {
      marks: [new Date("2026-11-02T09:30:00Z"), new Error("synthetic failure")],
    });
    const raw = written[written.length - 1] as string;
    expect(raw).toContain("2026-11-02T09:30:00.000Z");
    expect(raw).toContain('"name":"Error"');
    expect(raw).not.toContain("stack");
  });
});
