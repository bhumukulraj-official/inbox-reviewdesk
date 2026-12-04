// Job-runner integration test — prompt 35 (RD-05; §S5). The advisory
// lock makes overlapping runs impossible: a second run against a held
// lock exits with 2 and does no work. Real Postgres advisory lock via
// two Prisma clients (session-scoped, like two processes). Synthetic
// data only.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { parseJobArgs, runJob } from "@/domain/ops/runner";
import { PrismaClient } from "@/generated/prisma/client";

import { testClient, truncateAll } from "./helpers/db";

let prisma: PrismaClient;
let second: PrismaClient;

beforeAll(() => {
  prisma = testClient();
  second = testClient();
});

afterAll(async () => {
  await truncateAll(prisma);
  await prisma.$disconnect();
  await second.$disconnect();
});

const LOCK_KEY = 735535001; // same stable key as scripts/backup-age-check.ts

describe("runJob advisory lock (concurrent runs)", () => {
  it("a second run against a held lock exits 2 without doing work", async () => {
    // Holder: acquires the lock on one connection (like process A).
    const held = await prisma.$queryRaw<Array<{ locked: boolean }>>`
      SELECT pg_try_advisory_lock(${LOCK_KEY}) AS locked`;
    expect(held[0].locked).toBe(true);

    try {
      let ran = false;
      const code = await runJob("concurrent-probe", parseJobArgs(["--apply"]), {
        tryLock: async () => {
          const rows = await second.$queryRaw<Array<{ locked: boolean }>>`
            SELECT pg_try_advisory_lock(${LOCK_KEY}) AS locked`;
          return rows[0].locked === true;
        },
        releaseLock: async () => {
          await second.$queryRaw`SELECT pg_advisory_unlock(${LOCK_KEY})`;
        },
        run: async () => {
          ran = true;
          return { counts: {} };
        },
      });
      expect(code).toBe(2);
      expect(ran).toBe(false);
    } finally {
      await prisma.$queryRaw`SELECT pg_advisory_unlock(${LOCK_KEY})`;
    }
  });

  it("a fresh run acquires the lock and reports the summary", async () => {
    const code = await runJob("fresh-probe", parseJobArgs([]), {
      tryLock: async () => {
        const rows = await prisma.$queryRaw<Array<{ locked: boolean }>>`
          SELECT pg_try_advisory_lock(${LOCK_KEY}) AS locked`;
        return rows[0].locked === true;
      },
      releaseLock: async () => {
        await prisma.$queryRaw`SELECT pg_advisory_unlock(${LOCK_KEY})`;
      },
      run: async () => ({ counts: { processed: 1 } }),
    });
    expect(code).toBe(0);
  });

  it("the lock is released after a failing run (no leak)", async () => {
    await runJob("failing-probe", parseJobArgs([]), {
      tryLock: async () => {
        const rows = await prisma.$queryRaw<Array<{ locked: boolean }>>`
          SELECT pg_try_advisory_lock(${LOCK_KEY}) AS locked`;
        return rows[0].locked === true;
      },
      releaseLock: async () => {
        await prisma.$queryRaw`SELECT pg_advisory_unlock(${LOCK_KEY})`;
      },
      run: async () => {
        throw new Error("synthetic failure");
      },
      onExit: (c) => c,
    });
    // The lock must be free again — a later run acquires it.
    const rows = await second.$queryRaw<Array<{ locked: boolean }>>`
      SELECT pg_try_advisory_lock(${LOCK_KEY}) AS locked`;
    expect(rows[0].locked).toBe(true);
    await second.$queryRaw`SELECT pg_advisory_unlock(${LOCK_KEY})`;
  });
});
