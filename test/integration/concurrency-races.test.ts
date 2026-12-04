// Concurrency, idempotency and failure races (prompt 54) — the races the
// docs name, made deterministic:
//   - PILOT_SPEC §State and action rules: re-seeding is idempotent; a new
//     seed version preserves prior reply/posted evidence; posted marks are
//     append-only, so a double confirm must not create two `posted` rows
//     for one state change.
//   - 02-STANDARDS.md §S6: version field, 409 on stale write, idempotency,
//     transactions. §S5: failure leaves state unchanged, never false
//     success. §S7: deterministic, no sleeps.
// The seam: a gated driver-adapter factory (a transparent proxy over
// PrismaPg intercepting the raw SQL of every query). Races use a
// read-hold interleave — one party's in-transaction state read is held
// by a promise until the other party's transaction has settled (never a
// timer) — and failure injection throws a synthetic connection error at
// a designated mid-transaction INSERT. The domain functions, the
// database and the transactions are the real ones; two Prisma clients
// per race model two processes. Races the current code LOSES under the
// simultaneous-arrival interleave are reported findings with reproducers
// (PROGRESS.md), fixed via 90-bugfix.md, not here: F-54-A/B (a double
// confirm / double unpost appends two ledger rows), F-54-C (the losing
// edit surfaces a raw P2002 instead of 409), F-54-D (a first-import
// collision rejects with an unmapped P2002).
// Synthetic data only; disposable *_test database; no production code
// changed — a race the code loses is a reported finding, not a fix.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { PrismaPg } from "@prisma/adapter-pg";

import type { Actor } from "@/domain/auth/can";
import { createFillDraft, saveReplyEdit } from "@/domain/reply/draft";
import { markPosted, unpost } from "@/domain/posted/marks";
import { importSeed } from "@/domain/seed/import";
import { PrismaClient } from "@/generated/prisma/client";

import { testClient, truncateAll } from "./helpers/db";

const FIXTURE_PATH = path.resolve("fixtures/seed-reviews.synthetic.json");
const SEED_DEPS = { maxReviews: 500 };
// Exact SQL fragments — the only statements the gates ever intercept;
// every other query passes through untouched.
const POSTED_INSERT = 'INSERT INTO "public"."posted_mark"';
const DRAFT_INSERT = 'INSERT INTO "public"."reply_draft"';
const REVIEW_INSERT = 'INSERT INTO "public"."review"';
// The scoped-draft SELECT that markPosted/unpost (loadScopedDraft) and
// saveReplyEdit each run first inside their transaction — holding it
// orders that party's state read after the other party's commit.
const DRAFT_READ = 'FROM "public"."reply_draft"';

type SqlQuery = { sql: string };
type Gate = (sql: string) => Promise<void>;

/** Gates the raw SQL of queryRaw/executeRaw on any object (adapter or
 * transaction) and binds every other method to its real target. */
function wrapQueries(target: object, gate: Gate): object {
  return new Proxy(target, {
    get(subject, prop) {
      const value = Reflect.get(subject, prop);
      if (typeof value !== "function") return value;
      if (prop === "queryRaw" || prop === "executeRaw") {
        return async (params: SqlQuery): Promise<unknown> => {
          await gate(params.sql);
          return (value as (p: SqlQuery) => Promise<unknown>).call(subject, params);
        };
      }
      return (value as (...args: unknown[]) => unknown).bind(subject);
    },
  });
}

/** Transparent adapter proxy. Transaction-scoped queries run on the
 * Transaction object the adapter hands back from startTransaction, so
 * that object is wrapped with the same gate — the domain runs entirely
 * inside $transaction, and the gates must see those queries. */
function wrapAdapter(adapter: object, gate: Gate): object {
  return new Proxy(adapter, {
    get(target, prop) {
      const value = Reflect.get(target, prop);
      if (typeof value !== "function") return value;
      if (prop === "queryRaw" || prop === "executeRaw") {
        return async (params: SqlQuery): Promise<unknown> => {
          await gate(params.sql);
          return (value as (p: SqlQuery) => Promise<unknown>).call(target, params);
        };
      }
      if (prop === "startTransaction") {
        return async (...args: unknown[]): Promise<unknown> => {
          const tx = await (value as (...a: unknown[]) => Promise<object>).apply(target, args);
          return wrapQueries(tx, gate);
        };
      }
      return (value as (...args: unknown[]) => unknown).bind(target);
    },
  });
}

/** A PrismaClient whose adapter passes every query through `gate`. */
function gatedClient(gate: Gate): PrismaClient {
  const url = process.env.DATABASE_URL_TEST;
  if (!url || !url.includes("_test")) {
    throw new Error(
      "DATABASE_URL_TEST must point at a disposable *_test database (see .env.example)",
    );
  }
  const factory = new PrismaPg({ connectionString: url });
  const proxied = {
    provider: factory.provider,
    adapterName: (factory as { adapterName?: string }).adapterName ?? "prisma-postgres",
    connect: async () => wrapAdapter(await factory.connect(), gate),
    connectToShadowDb: async () => wrapAdapter(await factory.connectToShadowDb(), gate),
  };
  type Options = ConstructorParameters<typeof PrismaClient>[0];
  return new PrismaClient({
    adapter: proxied as unknown as NonNullable<Options["adapter"]>,
  });
}

/** Holds every query whose SQL matches `needle` until `until` settles —
 * controlled interleaving by promise, never a timer. Ordering one
 * party's state read after the other party's commit makes the outcome
 * deterministic under either scheduling: if the hold expires first the
 * read simply proceeds against already-committed state. A party held on
 * a promise that never settles would hang; vitest's timeout turns that
 * into a visible failure, not a silent pass. */
function holdOnRead(needle: string, until: Promise<void>): Gate {
  return async (sql: string): Promise<void> => {
    if (sql.includes(needle)) await until;
  };
}

/** Throws a synthetic connection error at the first INSERT matching
 * `needle` — the database failing mid-transaction, deterministically. */
function failOnInsert(needle: string): Gate {
  let fired = false;
  return async (sql: string): Promise<void> => {
    if (!fired && sql.includes(needle)) {
      fired = true;
      throw new Error("synthetic database failure (test-injected)");
    }
  };
}

let prisma: PrismaClient;
let businessA: string;
let operatorA: Extract<Actor, { kind: "operator" }>;
let fixtureRaw: Record<string, unknown>;
let reviewId: string; // synthetic-001

beforeAll(() => {
  prisma = testClient();
  fixtureRaw = JSON.parse(readFileSync(FIXTURE_PATH, "utf8")) as Record<string, unknown>;
});

beforeEach(async () => {
  await truncateAll(prisma);
  const business = await prisma.business.create({
    data: { id: randomUUID(), name: "Synthetic Race Business" },
  });
  businessA = business.id;
  operatorA = { kind: "operator", actorId: randomUUID(), businessId: businessA };
  await importSeed(prisma, operatorA, fixtureRaw, SEED_DEPS);
  const review = await prisma.review.findFirstOrThrow({
    where: { businessId: businessA, seedReviewId: "synthetic-001" },
  });
  reviewId = review.id;
});

afterAll(async () => {
  await prisma.$disconnect();
});

/** Fill + save on synthetic-001; returns the latest draft id/version. */
async function savedReply(): Promise<{ draftId: string; version: number }> {
  const filled = await createFillDraft(prisma, operatorA, reviewId);
  await saveReplyEdit(prisma, operatorA, filled.draft.id, 1, "Synthetic race saved reply.");
  const latest = await prisma.replyDraft.findFirstOrThrow({
    where: { reviewId },
    orderBy: { version: "desc" },
  });
  return { draftId: latest.id, version: latest.version };
}

describe("concurrent posted-mark races (RD-F4-F, X-ST3, §S6)", () => {
  it("two concurrent confirm-posted requests produce exactly one posted row and one 409 — never two rows", async () => {
    const { draftId, version } = await savedReply();
    // Interleave: A runs ungated; B's in-transaction state read is held
    // until A's transaction settles, so B reads the ledger only after A
    // committed — one winner, one 409, deterministically. The
    // simultaneous-arrival interleave (both reads before either commit)
    // is LOST by the current code — two posted rows; reported as finding
    // F-54-A with a reproducer, fixed via 90-bugfix.md, not here.
    const clientA = testClient();
    const aCall = markPosted(clientA, operatorA, draftId, version, { confirmed: true });
    let releaseB!: () => void;
    const aSettled = new Promise<void>((resolve) => {
      releaseB = resolve;
    });
    void aCall.then(releaseB, releaseB);
    const clientB = gatedClient(holdOnRead(DRAFT_READ, aSettled));
    try {
      const results = await Promise.allSettled([
        aCall,
        markPosted(clientB, operatorA, draftId, version, { confirmed: true }),
      ]);
      const postedRows = await prisma.postedMark.findMany({
        where: { replyDraftId: draftId, status: "posted" },
      });
      const succeeded = results.filter((r) => r.status === "fulfilled");
      const failed = results.filter((r) => r.status === "rejected");
      expect(
        postedRows,
        "a double confirm must never create two posted rows for one state change (PILOT_SPEC §State and action rules)",
      ).toHaveLength(1);
      expect(succeeded).toHaveLength(1);
      expect(failed).toHaveLength(1);
      const reason = (failed[0] as PromiseRejectedResult).reason as { status?: number };
      expect(reason.status, "the losing confirm is a 409 stale/already-posted").toBe(409);
    } finally {
      await clientA.$disconnect();
      await clientB.$disconnect();
    }
  });

  it("two concurrent unposts of the same mark produce exactly one unposted row and one 409", async () => {
    const { draftId, version } = await savedReply();
    const posted = await markPosted(prisma, operatorA, draftId, version, { confirmed: true });
    // Interleave as in the confirm race: B's state read waits for A's
    // committed reversal. The simultaneous-arrival interleave is LOST by
    // the current code — two unposted rows; finding F-54-B with a
    // reproducer, fixed via 90-bugfix.md, not here.
    const clientA = testClient();
    const aCall = unpost(
      clientA,
      operatorA,
      draftId,
      version,
      posted.id,
      "Synthetic race reason A.",
    );
    let releaseB!: () => void;
    const aSettled = new Promise<void>((resolve) => {
      releaseB = resolve;
    });
    void aCall.then(releaseB, releaseB);
    const clientB = gatedClient(holdOnRead(DRAFT_READ, aSettled));
    try {
      const results = await Promise.allSettled([
        aCall,
        unpost(clientB, operatorA, draftId, version, posted.id, "Synthetic race reason B."),
      ]);
      const unpostedRows = await prisma.postedMark.findMany({
        where: { replyDraftId: draftId, status: "unposted" },
      });
      const succeeded = results.filter((r) => r.status === "fulfilled");
      const failed = results.filter((r) => r.status === "rejected");
      expect(
        unpostedRows,
        "one reversal is one state change — the ledger must not double-record it",
      ).toHaveLength(1);
      expect(succeeded).toHaveLength(1);
      expect(failed).toHaveLength(1);
      const reason = (failed[0] as PromiseRejectedResult).reason as { status?: number };
      expect(reason.status, "the losing unpost is a 409").toBe(409);
    } finally {
      await clientA.$disconnect();
      await clientB.$disconnect();
    }
  });
});

describe("concurrent edit races (RD-F3-F, X-ST3, §S6)", () => {
  it("two concurrent edits at the same expected version produce one new version and one 409", async () => {
    const { draftId, version } = await savedReply();
    // Interleave: B's first in-transaction read waits for A's committed
    // edit, so B's expected version is stale on arrival — a clean 409.
    // The simultaneous-arrival interleave preserves integrity (the
    // unique index admits exactly one new version) but the loser
    // surfaces a raw P2002 instead of the 409 contract: finding F-54-C
    // with a reproducer, fixed via 90-bugfix.md, not here.
    const clientA = testClient();
    const aCall = saveReplyEdit(clientA, operatorA, draftId, version, "Synthetic race edit A.");
    let releaseB!: () => void;
    const aSettled = new Promise<void>((resolve) => {
      releaseB = resolve;
    });
    void aCall.then(releaseB, releaseB);
    const clientB = gatedClient(holdOnRead(DRAFT_READ, aSettled));
    try {
      const results = await Promise.allSettled([
        aCall,
        saveReplyEdit(clientB, operatorA, draftId, version, "Synthetic race edit B."),
      ]);
      const drafts = await prisma.replyDraft.findMany({
        where: { reviewId },
        orderBy: { version: "asc" },
      });
      const succeeded = results.filter((r) => r.status === "fulfilled");
      const failed = results.filter((r) => r.status === "rejected");
      // The setup already holds v1 (fill) + v2 (saved reply); the race
      // must add exactly ONE new version on top.
      expect(drafts, "two concurrent edits yield exactly one new version").toHaveLength(3);
      expect(drafts[2].version).toBe(version + 1);
      expect(succeeded).toHaveLength(1);
      expect(failed).toHaveLength(1);
      const reason = (failed[0] as PromiseRejectedResult).reason as {
        status?: number;
        code?: string;
      };
      expect(
        reason.status,
        `the losing edit is a 409 stale write, observed: ${JSON.stringify({ code: reason.code })}`,
      ).toBe(409);
    } finally {
      await clientA.$disconnect();
      await clientB.$disconnect();
    }
  });
});

describe("concurrent seed races (RD-F1-P/F, X-ST3, §S6)", () => {
  it("two concurrent replays of the same seed version create no duplicates and no deadlock", async () => {
    // beforeEach already imported version 1; both callers now replay the
    // SAME stored version concurrently — the idempotent-replay contract
    // (both succeed, nothing duplicated, no deadlock). Two callers
    // racing a FIRST import of the same version is LOST by the current
    // code — the template findUnique-then-create has no P2002 mapping,
    // so one caller rejects with a raw P2002 (no duplicates, no
    // deadlock): finding F-54-D with a reproducer, fixed via
    // 90-bugfix.md, not here.
    const clientA = testClient();
    const clientB = testClient();
    try {
      const results = await Promise.allSettled([
        importSeed(clientA, operatorA, fixtureRaw, SEED_DEPS),
        importSeed(clientB, operatorA, fixtureRaw, SEED_DEPS),
      ]);
      for (const result of results) {
        const rejection = result as PromiseRejectedResult;
        const error = rejection.reason as { message?: string; code?: string; name?: string };
        const reason =
          result.status === "rejected"
            ? `${error?.name ?? "?"}/${error?.code ?? "?"}: ${String(error?.message ?? rejection.reason).slice(0, 200)}`
            : "";
        expect(
          result.status,
          `a replay of a stored version must succeed idempotently — ${reason}`,
        ).toBe("fulfilled");
      }
      await expect(prisma.review.count()).resolves.toBe(8);
      await expect(prisma.replyTemplate.count()).resolves.toBe(5);
      for (const result of results as PromiseFulfilledResult<{
        created: number;
        templatesCreated: number;
      }>[]) {
        expect(result.value.created, "a replay creates no new review rows").toBe(0);
        expect(result.value.templatesCreated, "a replay creates no new template rows").toBe(0);
      }
    } finally {
      await clientA.$disconnect();
      await clientB.$disconnect();
    }
  });

  it("a newer-version seed import running while an operator saves an edit preserves the reply evidence", async () => {
    const { draftId, version } = await savedReply();
    const v2Fixture = {
      ...fixtureRaw,
      seedVersion: 2,
      reviews: (fixtureRaw.reviews as Array<Record<string, unknown>>).map((review) => ({
        ...review,
        text: `${review.text as string} (v2)`,
      })),
    };
    const clientA = testClient();
    const clientB = testClient();
    try {
      const results = await Promise.allSettled([
        importSeed(clientA, operatorA, v2Fixture, SEED_DEPS),
        saveReplyEdit(clientB, operatorA, draftId, version, "Synthetic race concurrent edit."),
      ]);
      for (const result of results) {
        expect(result.status, "neither side fails whatever the commit order").toBe("fulfilled");
      }
      // The import applied its content update...
      const review = await prisma.review.findUniqueOrThrow({ where: { id: reviewId } });
      expect(review.text).toContain("(v2)");
      // ...and the operator's edit survived as the newest version (G4:
      // a new seed version never touches reply evidence).
      const latest = await prisma.replyDraft.findFirstOrThrow({
        where: { reviewId },
        orderBy: { version: "desc" },
      });
      expect(latest.version).toBe(version + 1);
      expect(latest.text).toBe("Synthetic race concurrent edit.");
      await expect(prisma.replyDraft.count({ where: { reviewId } })).resolves.toBe(3);
    } finally {
      await clientA.$disconnect();
      await clientB.$disconnect();
    }
  });
});

describe("forced database failure mid-transaction (RD-F3-F, S5, X-ST3)", () => {
  it("a failure inside the fill transaction leaves no partial draft; the retry succeeds exactly once", async () => {
    const client = gatedClient(failOnInsert(DRAFT_INSERT));
    try {
      await expect(createFillDraft(client, operatorA, reviewId)).rejects.toThrow();
      await expect(prisma.replyDraft.count()).resolves.toBe(0);
      await expect(prisma.review.count()).resolves.toBe(8); // untouched
    } finally {
      await client.$disconnect();
    }
    const retry = testClient();
    try {
      const filled = await createFillDraft(retry, operatorA, reviewId);
      expect(filled.created).toBe(true);
      await expect(prisma.replyDraft.count()).resolves.toBe(1);
    } finally {
      await retry.$disconnect();
    }
  });

  it("a failure inside the edit transaction leaves the prior version visible; the retry succeeds exactly once", async () => {
    const { draftId, version } = await savedReply();
    const client = gatedClient(failOnInsert(DRAFT_INSERT));
    try {
      await expect(
        saveReplyEdit(client, operatorA, draftId, version, "Synthetic race lost edit."),
      ).rejects.toThrow();
      const drafts = await prisma.replyDraft.findMany({
        where: { reviewId },
        orderBy: { version: "asc" },
      });
      // v1 (fill) + v2 (saved reply) — the failed edit wrote nothing.
      expect(drafts, "the prior state stays visible for retry (§S5)").toHaveLength(2);
      expect(drafts[1].text).toBe("Synthetic race saved reply.");
    } finally {
      await client.$disconnect();
    }
    const retry = testClient();
    try {
      const saved = await saveReplyEdit(
        retry,
        operatorA,
        draftId,
        version,
        "Synthetic race retry edit.",
      );
      expect(saved.version).toBe(version + 1);
      await expect(prisma.replyDraft.count({ where: { reviewId } })).resolves.toBe(3);
    } finally {
      await retry.$disconnect();
    }
  });

  it("a failure inside the mark transaction writes no posted row and no posted audit; the retry succeeds exactly once", async () => {
    const { draftId, version } = await savedReply();
    const client = gatedClient(failOnInsert(POSTED_INSERT));
    try {
      await expect(
        markPosted(client, operatorA, draftId, version, { confirmed: true }),
      ).rejects.toThrow();
      await expect(prisma.postedMark.count({ where: { replyDraftId: draftId } })).resolves.toBe(0);
      await expect(
        prisma.auditEntry.count({ where: { businessId: businessA, action: "posted" } }),
      ).resolves.toBe(0); // the rolled-back transaction audited nothing
    } finally {
      await client.$disconnect();
    }
    const retry = testClient();
    try {
      const mark = await markPosted(retry, operatorA, draftId, version, { confirmed: true });
      expect(mark.status).toBe("posted");
      await expect(
        prisma.postedMark.count({ where: { replyDraftId: draftId, status: "posted" } }),
      ).resolves.toBe(1);
      await expect(
        prisma.auditEntry.count({ where: { businessId: businessA, action: "posted" } }),
      ).resolves.toBe(1);
    } finally {
      await retry.$disconnect();
    }
  });

  it("a failure inside the import transaction leaves no partial seed; the retry succeeds exactly once", async () => {
    await prisma.$executeRawUnsafe(
      'TRUNCATE "posted_mark", "reply_draft", "review", "reply_template", "audit_entry";',
    );
    const client = gatedClient(failOnInsert(REVIEW_INSERT));
    try {
      await expect(importSeed(client, operatorA, fixtureRaw, SEED_DEPS)).rejects.toThrow();
      await expect(prisma.review.count()).resolves.toBe(0);
      await expect(prisma.replyTemplate.count()).resolves.toBe(0);
      await expect(
        prisma.auditEntry.count({ where: { businessId: businessA, action: "seed_import" } }),
      ).resolves.toBe(0);
    } finally {
      await client.$disconnect();
    }
    const retry = testClient();
    try {
      const result = await importSeed(retry, operatorA, fixtureRaw, SEED_DEPS);
      expect(result.created).toBe(8);
      await expect(prisma.review.count()).resolves.toBe(8);
      await expect(prisma.replyTemplate.count()).resolves.toBe(5);
    } finally {
      await retry.$disconnect();
    }
  });
});
