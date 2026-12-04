// Log capture (prompt 53; X-SEC2, 02-STANDARDS.md §S1/§S3, ARCHITECTURE
// §Security and privacy model: "Keep review/reply data out of logs").
// The task says: read the log output of the test run and assert it. The
// server-action log call sites (load-seed, reply-actions, posted-actions)
// need a live request context and are covered by the staging smoke
// (prompt 70); this file sweeps the runtime log output the test run
// itself produces — the ops runner's structured lines around a real
// retention purge over aged sentinel data, plus the locked and failing
// paths. The redaction layer itself is unit-tested (logger.test.ts);
// this is the end-to-end sweep of real stdout. Synthetic data only;
// real database; no production code changed.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { purgeExpired } from "@/domain/privacy/purge";
import { parseJobArgs, runJob } from "@/domain/ops/runner";
import { PrismaClient } from "@/generated/prisma/client";

import { testClient, truncateAll } from "./helpers/db";

const LOCK_KEY = 735535002; // the retention-purge job's stable key
const AGED = new Date("2026-08-01T09:00:00Z"); // > 90 days before the runs
const REVIEW_TXT = "Sentinel log review text — must never appear in any log line.";
const AUTHOR = "Sentinel Log Author One";
const REPLY_TXT = "Sentinel log reply text — must never appear in any log line.";
const FAIL_DETAIL = "Sentinel log failure detail — must never appear in any log line.";

let prisma: PrismaClient;
let second: PrismaClient;
let businessId: string;
let reviewId: string;
let secretSentinels: string[] = [];

function captureStdout(): { lines: string[]; restore: () => void } {
  const lines: string[] = [];
  const spy = vi.spyOn(process.stdout, "write").mockImplementation(((
    chunk: string | Uint8Array,
  ) => {
    lines.push(String(chunk));
    return true;
  }) as typeof process.stdout.write);
  return { lines, restore: () => spy.mockRestore() };
}

function jsonLines(lines: readonly string[]): Array<Record<string, unknown>> {
  const parsed: Array<Record<string, unknown>> = [];
  for (const line of lines) {
    for (const part of line.split("\n")) {
      const trimmed = part.trim();
      if (!trimmed.startsWith("{")) continue;
      try {
        parsed.push(JSON.parse(trimmed) as Record<string, unknown>);
      } catch {
        // Not a JSON line — the raw sweep below still covers it.
      }
    }
  }
  return parsed;
}

/** X-SEC2 sweep: no review/reply text, author label, password material,
 * session stamp, JWT-shaped token or config secret in any captured byte. */
function expectLogsClean(output: string): void {
  for (const sentinel of [REVIEW_TXT, AUTHOR, REPLY_TXT, FAIL_DETAIL]) {
    expect(output).not.toContain(sentinel);
  }
  expect(output).not.toContain("$argon2");
  expect(output).not.toContain("passwordHash");
  expect(output).not.toContain("sessionVersion");
  expect(output).not.toContain("eyJ");
  for (const secret of secretSentinels) {
    expect(output).not.toContain(secret);
  }
}

beforeAll(() => {
  prisma = testClient();
  second = testClient();
  const candidates = [
    process.env.SESSION_SECRET,
    process.env.DATABASE_URL,
    process.env.DATABASE_URL_TEST,
  ];
  secretSentinels = candidates.filter(
    (value): value is string => typeof value === "string" && value.length >= 8,
  );
});

beforeEach(async () => {
  await truncateAll(prisma);
  const business = await prisma.business.create({
    data: { id: randomUUID(), name: "Synthetic Log Business" },
  });
  businessId = business.id;
  const review = await prisma.review.create({
    data: {
      id: randomUUID(),
      businessId,
      seedReviewId: "sentinel-log-001",
      seedVersion: 1,
      sourceLabel: "synthetic",
      locationLabel: "Synthetic Log Location",
      rating: 3,
      authorLabel: AUTHOR,
      text: REVIEW_TXT,
      reviewedAt: AGED,
    },
  });
  reviewId = review.id;
  const template = await prisma.replyTemplate.create({
    data: {
      id: randomUUID(),
      businessId,
      rating: review.rating,
      version: 1,
      body: "Synthetic log template body.",
      variables: [],
      approvedBy: "Synthetic Log Approver",
    },
  });
  await prisma.replyDraft.create({
    data: {
      id: randomUUID(),
      businessId,
      reviewId,
      templateId: template.id,
      templateVersion: 1,
      version: 1,
      text: REPLY_TXT,
      editedBy: randomUUID(),
      createdAt: AGED,
    },
  });
});

afterAll(async () => {
  await prisma.$disconnect();
  await second.$disconnect();
});

describe("runtime log capture (X-SEC2)", () => {
  it("the retention purge logs a counts-only summary — no review text, reply text, author label, hashes or secrets", async () => {
    const { lines, restore } = captureStdout();
    let code = 1;
    try {
      code = await runJob("retention-purge", parseJobArgs(["--apply"]), {
        tryLock: async () => {
          const rows = await prisma.$queryRaw<Array<{ locked: boolean }>>`
            SELECT pg_try_advisory_lock(${LOCK_KEY}) AS locked`;
          return rows[0].locked === true;
        },
        releaseLock: async () => {
          await prisma.$queryRaw`SELECT pg_advisory_unlock(${LOCK_KEY})`;
        },
        run: async () => {
          const result = await purgeExpired(
            prisma,
            { replyRetentionDays: 90, auditRetentionDays: 0 },
            true,
          );
          return {
            counts: {
              reviewsAnonymised: result.reviewsAnonymised,
              repliesAnonymised: result.repliesAnonymised,
              referencesNulled: result.referencesNulled,
            },
          };
        },
      });
    } finally {
      restore();
    }
    expect(code).toBe(0);

    // Positive control: the run really logged a summary with counts.
    const summary = jsonLines(lines).find((line) => line.code === "job_summary");
    expect(summary, "the run must log its summary").toBeDefined();
    expect(summary?.job).toBe("retention-purge");
    expect(summary?.reviewsAnonymised).toBe(1);

    // The sweep: nothing sensitive in any captured byte.
    expectLogsClean(lines.join(""));

    // The purge really ran (not vacuously clean).
    const review = await prisma.review.findUniqueOrThrow({ where: { id: reviewId } });
    expect(review.text).not.toContain("Sentinel");
  });

  it("a locked run logs the skip with the job name only — no data (X-SEC2)", async () => {
    const held = await second.$queryRaw<Array<{ locked: boolean }>>`
      SELECT pg_try_advisory_lock(${LOCK_KEY}) AS locked`;
    expect(held[0].locked).toBe(true);
    const { lines, restore } = captureStdout();
    let code = 0;
    try {
      code = await runJob("retention-purge", parseJobArgs(["--apply"]), {
        tryLock: async () => {
          const rows = await prisma.$queryRaw<Array<{ locked: boolean }>>`
            SELECT pg_try_advisory_lock(${LOCK_KEY}) AS locked`;
          return rows[0].locked === true;
        },
        releaseLock: async () => {
          await prisma.$queryRaw`SELECT pg_advisory_unlock(${LOCK_KEY})`;
        },
        run: async () => ({ counts: {} }),
      });
    } finally {
      restore();
      await second.$queryRaw`SELECT pg_advisory_unlock(${LOCK_KEY})`;
    }
    expect(code).toBe(2);
    const skipped = jsonLines(lines).find((line) => line.code === "job_skipped_locked");
    expect(skipped, "the skipped run must log").toBeDefined();
    expect(skipped?.job).toBe("retention-purge");
    expectLogsClean(lines.join(""));
  });

  it("a failing run logs the error code only — the failure detail never rides along (X-SEC2)", async () => {
    const { lines, restore } = captureStdout();
    let code = 0;
    try {
      code = await runJob("failing-probe", parseJobArgs(["--apply"]), {
        tryLock: async () => {
          const rows = await prisma.$queryRaw<Array<{ locked: boolean }>>`
            SELECT pg_try_advisory_lock(${LOCK_KEY}) AS locked`;
          return rows[0].locked === true;
        },
        releaseLock: async () => {
          await prisma.$queryRaw`SELECT pg_advisory_unlock(${LOCK_KEY})`;
        },
        run: async () => {
          throw new Error(FAIL_DETAIL);
        },
      });
    } finally {
      restore();
    }
    expect(code).toBe(1);
    const failed = jsonLines(lines).find((line) => line.code === "job_failed");
    expect(failed, "the failing run must log").toBeDefined();
    // The structured line carries the error code — never the message.
    expectLogsClean(lines.join(""));
  });
});
