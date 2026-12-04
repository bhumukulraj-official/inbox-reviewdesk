// backup-age-check job (prompt 35). Reads the timestamp of the newest
// file in the configured backup location and exits non-zero when the
// backup is older than BACKUP_RETENTION_DAYS (default 7, RD-05/DEPLOYMENT
// §Backups). Uses no review data — only file names and timestamps are
// logged, and the log line carries the job name, age and counts only.
// Exit codes: 0 fresh, 1 stale or unreadable, 2 skipped-because-locked.
import { readdirSync, statSync } from "node:fs";
import path from "node:path";

import { PrismaPg } from "@prisma/adapter-pg";
import { z } from "zod";

import { runJob, parseJobArgs, type JobResult } from "../src/domain/ops/runner";
import { PrismaClient } from "../src/generated/prisma/client";
import { createLogger } from "../src/lib/logger";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

const configSchema = z.object({
  backupDir: z.string().min(1),
  maxAgeDays: z.number().int().min(0),
});

export interface BackupAgeOptions {
  backupDir?: string;
  maxAgeDays?: number;
  now?: Date;
}

/**
 * Pure-ish core: newest mtime under backupDir vs maxAgeDays. Returns the
 * age in days (Infinity when no backup exists) so the job and the tests
 * share one implementation.
 */
export function backupAgeDays(
  backupDir: string,
  now: Date = new Date(),
): { ageDays: number; newestFile: string | null } {
  let entries: string[];
  try {
    entries = readdirSync(backupDir);
  } catch {
    return { ageDays: Number.POSITIVE_INFINITY, newestFile: null };
  }
  let newest = 0;
  let newestFile: string | null = null;
  for (const entry of entries) {
    try {
      const stats = statSync(path.join(backupDir, entry));
      if (stats.isFile() && stats.mtimeMs > newest) {
        newest = stats.mtimeMs;
        newestFile = entry;
      }
    } catch {
      // Unreadable entries are skipped — the job reports what it can see.
    }
  }
  if (newest === 0) return { ageDays: Number.POSITIVE_INFINITY, newestFile: null };
  return { ageDays: (now.getTime() - newest) / MS_PER_DAY, newestFile };
}

export interface BackupAgeResult extends JobResult {
  stale: boolean;
}

export async function checkBackupAge(options: BackupAgeOptions = {}): Promise<BackupAgeResult> {
  const backupDir = options.backupDir ?? process.env.BACKUP_DIR ?? "backups";
  const maxAgeDays =
    options.maxAgeDays ?? Number.parseInt(process.env.BACKUP_RETENTION_DAYS ?? "7", 10);
  const { ageDays, newestFile } = backupAgeDays(backupDir, options.now);
  const stale = ageDays > maxAgeDays;
  return {
    counts: {
      ageDays: Number.isFinite(ageDays) ? Math.floor(ageDays) : -1,
      maxAgeDays,
      stale: stale ? 1 : 0,
    },
    note: newestFile === null ? "no backup found" : `newest backup checked`,
    stale,
  };
}

async function main(): Promise<void> {
  const args = parseJobArgs(process.argv.slice(2));
  const config = configSchema.parse({
    backupDir: process.env.BACKUP_DIR ?? "backups",
    maxAgeDays: Number.parseInt(process.env.BACKUP_RETENTION_DAYS ?? "7", 10),
  });

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });
  // Advisory lock key: a fixed bigint for this job (no review data).
  const LOCK_KEY = 735535001; // stable id for "backup-age-check"

  // The job result decides the exit code: stale or unreadable → 1.
  let stale = false;
  const exitCode = await runJob("backup-age-check", args, {
    tryLock: async () => {
      const rows = await prisma.$queryRaw<Array<{ locked: boolean }>>`
        SELECT pg_try_advisory_lock(${LOCK_KEY}) AS locked`;
      return rows[0]?.locked === true;
    },
    releaseLock: async () => {
      await prisma.$queryRaw`SELECT pg_advisory_unlock(${LOCK_KEY})`;
    },
    run: async () => {
      const result = await checkBackupAge({
        backupDir: config.backupDir,
        maxAgeDays: config.maxAgeDays,
      });
      stale = result.stale;
      return result;
    },
    logger: createLogger(),
    onExit: (code) => (code === 0 && stale ? 1 : code),
  });

  await prisma.$disconnect();
  if (exitCode !== 0) process.exitCode = exitCode;
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (invokedDirectly) {
  void main();
}
