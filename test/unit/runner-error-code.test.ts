// Gap-pass test for the runner failure line (prompt 50; X-SEC2). The
// integration ops-lock probe exercises the "unknown" errorCode branch;
// the branch that keeps a thrown error's own `code` was never covered
// (coverage: runner.ts line 67). The failure line must carry the error
// code only — never the message, which can carry content. Synthetic data
// only; the logger is an injected fake, the unit under test is runJob.
import { describe, expect, it } from "vitest";

import { runJob } from "@/domain/ops/runner";
import type { Logger } from "@/lib/logger";

function fakeLogger(): Logger & {
  lines: Array<{ level: string; event: string; meta: Record<string, unknown> }>;
} {
  const lines: Array<{ level: string; event: string; meta: Record<string, unknown> }> = [];
  return {
    lines,
    debug: (event: string, meta: Record<string, unknown> = {}) =>
      lines.push({ level: "debug", event, meta }),
    info: (event: string, meta: Record<string, unknown> = {}) =>
      lines.push({ level: "info", event, meta }),
    warn: (event: string, meta: Record<string, unknown> = {}) =>
      lines.push({ level: "warn", event, meta }),
    error: (event: string, meta: Record<string, unknown> = {}) =>
      lines.push({ level: "error", event, meta }),
  };
}

const ARGS = { apply: false, extra: [] };

describe("runJob failure line (X-SEC2)", () => {
  it("keeps a thrown error's own code and never its message", async () => {
    const logger = fakeLogger();
    let released = false;
    const exit = await runJob("gap-probe", ARGS, {
      tryLock: async () => true,
      releaseLock: async () => {
        released = true;
      },
      run: async () => {
        throw Object.assign(new Error("synthetic failure mentioning business-42"), {
          code: "synthetic_code",
        });
      },
      logger,
    });

    expect(exit).toBe(1);
    const failure = logger.lines.find((line) => line.event === "job_failed");
    expect(failure).toBeDefined();
    expect(failure?.meta.errorCode).toBe("synthetic_code");
    // The message (which may carry content) never reaches the log line.
    expect(JSON.stringify(failure?.meta)).not.toContain("business-42");
    expect(JSON.stringify(failure?.meta)).not.toContain("synthetic failure");
    // The advisory lock is always released, failure or not.
    expect(released).toBe(true);
  });

  it("falls back to the unknown code when the error carries none", async () => {
    const logger = fakeLogger();
    const exit = await runJob("gap-probe", ARGS, {
      tryLock: async () => true,
      releaseLock: async () => {},
      run: async () => {
        throw new Error("synthetic plain failure");
      },
      logger,
    });
    expect(exit).toBe(1);
    const failure = logger.lines.find((line) => line.event === "job_failed");
    expect(failure?.meta.errorCode).toBe("unknown");
    expect(JSON.stringify(failure?.meta)).not.toContain("synthetic plain failure");
  });
});
