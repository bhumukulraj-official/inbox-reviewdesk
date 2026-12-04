// Operational job runner (prompt 35; 02-STANDARDS.md §S5: one-off scripts,
// structured logs, graceful failure). Plain Node functions — no job
// framework, no queue, no worker. A run is dry by default and requires an
// explicit `--apply` to mutate; a Postgres advisory lock makes overlapping
// runs impossible (the second exits without doing work); logs and the
// summary line carry the job name and counts only — never review or reply
// data (X-SEC2, §S3).
import { createLogger, type Logger } from "@/lib/logger";

export interface JobArgs {
  /** True only when --apply was passed; dry run otherwise. */
  apply: boolean;
  /** Remaining CLI flags (job-specific). */
  extra: string[];
}

export function parseJobArgs(argv: readonly string[]): JobArgs {
  const extra: string[] = [];
  let apply = false;
  for (const arg of argv) {
    if (arg === "--apply") apply = true;
    else extra.push(arg);
  }
  return { apply, extra };
}

export interface JobResult {
  /** Counts only — the summary line prints these and nothing else. */
  counts: Record<string, number>;
  /** Optional fixed sentence for the summary (no dynamic content). */
  note?: string;
}

export interface RunJobDeps {
  /** Acquire the advisory lock; returns false when another run holds it. */
  tryLock: () => Promise<boolean>;
  releaseLock: () => Promise<void>;
  /** The job body. Only called when apply is true (or for dry runs). */
  run: (args: JobArgs) => Promise<JobResult>;
  logger?: Logger;
  /** Exit-code mapper for failures (default: identity). */
  onExit?: (code: number) => number;
}

/**
 * Run one operational job. Returns the process exit code: 0 success,
 * 1 failure, 2 skipped-because-locked. The advisory lock is always
 * released; a failure logs one structured line with the error code only.
 */
export async function runJob(name: string, args: JobArgs, deps: RunJobDeps): Promise<number> {
  const logger = deps.logger ?? createLogger();
  const exit = deps.onExit ?? ((code: number) => code);

  const locked = await deps.tryLock();
  if (!locked) {
    // §S5 graceful failure: the second run does no work and says so.
    logger.warn("job_skipped_locked", { job: name });
    return exit(2);
  }
  try {
    const result = await deps.run(args);
    // Summary line: job name and counts only (X-SEC2).
    logger.info("job_summary", { job: name, apply: args.apply, ...result.counts });
    return exit(0);
  } catch (error) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? String((error as { code: unknown }).code)
        : "unknown";
    // One line, no stack, no content — the error code only.
    logger.error("job_failed", { job: name, errorCode: code });
    return exit(1);
  } finally {
    await deps.releaseLock();
  }
}
