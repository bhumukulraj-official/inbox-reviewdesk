// Job-runner unit tests — prompt 35 (RD-05 runner; §S5). Pure: arg
// parsing (dry-run default, --apply required), the lock/skip contract and
// the summary shape (job name and counts only — X-SEC2). Synthetic data
// only; no review or reply text in any fixture.
import { describe, expect, it } from "vitest";

import { parseJobArgs, runJob, type JobResult } from "@/domain/ops/runner";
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

describe("parseJobArgs (dry-run default)", () => {
  it("defaults to dry run and requires --apply to mutate", () => {
    expect(parseJobArgs([])).toEqual({ apply: false, extra: [] });
    expect(parseJobArgs(["--apply"]).apply).toBe(true);
    expect(parseJobArgs(["--other", "--apply", "x"]).apply).toBe(true);
    expect(parseJobArgs(["--other"]).apply).toBe(false);
  });

  it("collects unknown flags as extras without treating them as apply", () => {
    const args = parseJobArgs(["--dry-run-ish", "--apply=1"]);
    expect(args.apply).toBe(false);
    expect(args.extra).toEqual(["--dry-run-ish", "--apply=1"]);
  });
});

describe("runJob (lock, summary, failure)", () => {
  const baseDeps = {
    tryLock: async () => true,
    releaseLock: async () => {},
    run: async (): Promise<JobResult> => ({ counts: { processed: 3 } }),
  };

  it("skips with exit 2 when the lock is held by another run", async () => {
    const logger = fakeLogger();
    let ran = false;
    const code = await runJob("test-job", parseJobArgs([]), {
      ...baseDeps,
      tryLock: async () => false,
      run: async () => {
        ran = true;
        return { counts: {} };
      },
      logger,
    });
    expect(code).toBe(2);
    expect(ran).toBe(false);
    expect(logger.lines.some((l) => l.event === "job_skipped_locked")).toBe(true);
  });

  it("releases the lock even when the job fails", async () => {
    const logger = fakeLogger();
    let released = false;
    const code = await runJob("test-job", parseJobArgs([]), {
      tryLock: async () => true,
      releaseLock: async () => {
        released = true;
      },
      run: async () => {
        throw new Error("synthetic failure");
      },
      logger,
      onExit: (c) => c,
    });
    expect(code).toBe(1);
    expect(released).toBe(true);
    const failure = logger.lines.find((l) => l.event === "job_failed");
    expect(failure?.meta.errorCode).toBe("unknown");
  });

  it("logs the summary with the job name and counts only (X-SEC2)", async () => {
    const logger = fakeLogger();
    const code = await runJob("test-job", parseJobArgs(["--apply"]), {
      ...baseDeps,
      logger,
    });
    expect(code).toBe(0);
    const summary = logger.lines.find((l) => l.event === "job_summary");
    expect(summary?.meta).toMatchObject({ job: "test-job", apply: true, processed: 3 });
    // No review/reply content keys in the summary (the job never had any).
    expect(JSON.stringify(summary?.meta)).not.toMatch(/review|reply|author/i);
  });

  it("a dry run still reports the summary but marks apply=false", async () => {
    const logger = fakeLogger();
    await runJob("test-job", parseJobArgs([]), { ...baseDeps, logger });
    const summary = logger.lines.find((l) => l.event === "job_summary");
    expect(summary?.meta.apply).toBe(false);
  });
});
