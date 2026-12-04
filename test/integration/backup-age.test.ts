// backup-age-check job tests — prompt 35 (RD-05; DEPLOYMENT §Backups).
// Fresh vs stale timestamps against a temp directory; the pure core and
// the runner integration share one implementation. Synthetic data only.
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { backupAgeDays, checkBackupAge } from "../../scripts/backup-age-check";

const tempDirs: string[] = [];

function tempDir(): string {
  const made = path.join(mkdtempSync(path.join(tmpdir(), "backup-age-")));
  tempDirs.push(made);
  return made;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

const NOW = new Date("2026-12-04T12:00:00Z");

describe("backupAgeDays (pure core)", () => {
  it("reports the age of the newest file", () => {
    const dir = tempDir();
    const file = path.join(dir, "backup-2026-12-01.dump");
    writeFileSync(file, "synthetic", "utf8");
    const mtime = new Date("2026-12-01T12:00:00Z");
    utimesSync(file, mtime, mtime);
    const { ageDays, newestFile } = backupAgeDays(dir, NOW);
    expect(ageDays).toBeCloseTo(3, 5);
    expect(newestFile).toBe("backup-2026-12-01.dump");
  });

  it("reports Infinity when the directory is missing or empty", () => {
    expect(backupAgeDays(path.join(tempDir(), "nope"), NOW).ageDays).toBe(Number.POSITIVE_INFINITY);
    expect(backupAgeDays(tempDir(), NOW).ageDays).toBe(Number.POSITIVE_INFINITY);
  });

  it("ignores subdirectories and unreadable entries", () => {
    const dir = tempDir();
    mkdirSync(path.join(dir, "nested"));
    const file = path.join(dir, "backup.dump");
    writeFileSync(file, "synthetic", "utf8");
    const mtime = new Date("2026-12-03T12:00:00Z");
    utimesSync(file, mtime, mtime);
    expect(backupAgeDays(dir, NOW).ageDays).toBeCloseTo(1, 5);
  });
});

describe("checkBackupAge (job core)", () => {
  it("is fresh within BACKUP_RETENTION_DAYS", async () => {
    const dir = tempDir();
    const file = path.join(dir, "backup.dump");
    writeFileSync(file, "synthetic", "utf8");
    const mtime = new Date("2026-12-01T12:00:00Z");
    utimesSync(file, mtime, mtime);
    const result = await checkBackupAge({ backupDir: dir, maxAgeDays: 7, now: NOW });
    expect(result.stale).toBe(false);
    expect(result.counts.stale).toBe(0);
    expect(result.counts.ageDays).toBe(3);
  });

  it("is stale beyond the configured age", async () => {
    const dir = tempDir();
    const file = path.join(dir, "backup.dump");
    writeFileSync(file, "synthetic", "utf8");
    const mtime = new Date("2026-11-01T12:00:00Z");
    utimesSync(file, mtime, mtime);
    const result = await checkBackupAge({ backupDir: dir, maxAgeDays: 7, now: NOW });
    expect(result.stale).toBe(true);
    expect(result.counts.stale).toBe(1);
  });

  it("treats a missing backup directory as stale", async () => {
    const result = await checkBackupAge({
      backupDir: path.join(tempDir(), "missing"),
      maxAgeDays: 7,
      now: NOW,
    });
    expect(result.stale).toBe(true);
    expect(result.counts.ageDays).toBe(-1); // Infinity encoded as -1
  });
});
