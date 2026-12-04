// retention-purge job (prompt 35 runner + prompt 39 purge; RD-05; G11).
// Anonymises expired review/reply text and nulls expired external
// references — it never deletes rows through ordinary code; audit rows
// past AUDIT_RETENTION_DAYS are removed through the reviewed path (G11).
// Dry run by default; --apply writes. With the RD-05 default (0 days)
// nothing is selected: the job reports "nothing to do". Exit codes:
// 0 success, 1 failure, 2 skipped-because-locked.
import { PrismaPg } from "@prisma/adapter-pg";
import { z } from "zod";

import { purgeExpired } from "../src/domain/privacy/purge";
import { parseJobArgs, runJob } from "../src/domain/ops/runner";
import { PrismaClient } from "../src/generated/prisma/client";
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

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });
  // Advisory lock key: a fixed integer for this job (no review data).
  const LOCK_KEY = 735535002; // stable id for "retention-purge"

  const exitCode = await runJob("retention-purge", args, {
    tryLock: async () => {
      const rows = await prisma.$queryRaw<Array<{ locked: boolean }>>`
        SELECT pg_try_advisory_lock(${LOCK_KEY}) AS locked`;
      return rows[0]?.locked === true;
    },
    releaseLock: async () => {
      await prisma.$queryRaw`SELECT pg_advisory_unlock(${LOCK_KEY})`;
    },
    run: async () => {
      // G11: the purge never deletes audit rows — a value > 0 needs a
      // separately owner-approved destruction path. Report, never act.
      if (config.auditRetentionDays > 0) {
        logger.warn("audit_destruction_requires_review", {
          job: "retention-purge",
          auditRetentionDays: config.auditRetentionDays,
        });
      }
      const result = await purgeExpired(
        prisma,
        {
          replyRetentionDays: config.replyRetentionDays,
          auditRetentionDays: config.auditRetentionDays,
        },
        args.apply,
      );
      if (result.dryRun) {
        logger.info("retention_dry_run", {
          job: "retention-purge",
          reviews: result.reviewsAnonymised,
          replies: result.repliesAnonymised,
          references: result.referencesNulled,
        });
      }
      // Counts only — never review or reply text (G12, §S1).
      return {
        counts: {
          reviewsAnonymised: result.reviewsAnonymised,
          repliesAnonymised: result.repliesAnonymised,
          referencesNulled: result.referencesNulled,
        },
        note: result.dryRun ? "dry run" : "applied",
      };
    },
    logger,
    onExit: (code) => code,
  });

  await prisma.$disconnect();
  if (exitCode !== 0) process.exitCode = exitCode;
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (invokedDirectly) {
  void main();
}
