// retention-purge job skeleton (prompt 35; RD-05; G11). Parses the
// retention configuration, takes the advisory lock, and logs "nothing to
// do" — the purge logic itself is prompt 39 and requires the owner's
// approved retention days (default 0 = no automatic deletion, RD-05).
// This script never deletes data on its own. Exit codes: 0 success,
// 1 failure, 2 skipped-because-locked.
import { z } from "zod";

import { parseJobArgs, runJob } from "../src/domain/ops/runner";
import { createLogger } from "../src/lib/logger";

const configSchema = z.object({
  replyRetentionDays: z.number().int().min(0),
  auditRetentionDays: z.number().int().min(0),
});

export interface RetentionConfig {
  replyRetentionDays: number;
  auditRetentionDays: number;
}

export function parseRetentionConfig(env: NodeJS.ProcessEnv = process.env): RetentionConfig {
  const parsed = configSchema.parse({
    replyRetentionDays: Number.parseInt(env.REPLY_RETENTION_DAYS ?? "0", 10),
    auditRetentionDays: Number.parseInt(env.AUDIT_RETENTION_DAYS ?? "0", 10),
  });
  return parsed;
}

async function main(): Promise<void> {
  const args = parseJobArgs(process.argv.slice(2));
  const config = parseRetentionConfig();
  const logger = createLogger();

  // Prompt 39 fills the purge in behind the same lock and dry-run
  // contract. Until then the job is a no-op that says so (RD-05: no
  // automatic deletion until retention days are approved; default 0).
  const disabled = config.replyRetentionDays === 0 && config.auditRetentionDays === 0;
  const exitCode = await runJob("retention-purge", args, {
    // No database access in the skeleton: the lock is a no-op here and
    // becomes the real advisory lock in prompt 39 when the job touches
    // data. Keeping the shape identical means prompt 39 only fills `run`.
    tryLock: async () => true,
    releaseLock: async () => {},
    run: async () => {
      if (disabled) {
        logger.info("retention_nothing_to_do", {
          job: "retention-purge",
          reason: "retention_not_configured",
        });
        return { counts: { deleted: 0 }, note: "nothing to do" };
      }
      // Retention days are configured: prompt 39 implements the purge.
      // The skeleton must never mutate data — it reports and stops.
      logger.warn("retention_not_implemented", { job: "retention-purge" });
      return { counts: { deleted: 0 }, note: "not implemented" };
    },
    logger,
    onExit: (code) => code,
  });

  if (exitCode !== 0) process.exitCode = exitCode;
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (invokedDirectly) {
  void main();
}
