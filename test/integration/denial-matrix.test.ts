// Denial matrix (prompt 53; X-SEC1) — one named test per row of
// actor × resource × action, written from the documents, not the
// implementation:
//   - docs/product/PILOT_SPEC.md §Roles and permissions + the
//     "Permission failure" line of F1–F4
//   - docs/engineering/TESTING_STRATEGY.md §Security and operational
//     checks ("Anonymous/cross-operator users cannot read reviews,
//     templates, drafts or posted history; worker cannot mark posted")
//   - docs/architecture/ARCHITECTURE.md §Security and privacy model and
//     adr/ADR-003-auth.md (every query checks ownership; anonymous
//     denied; worker may order/fill but cannot mark posted or change
//     templates)
//   - 02-STANDARDS.md §S1 (deny by default; anonymous reaches only
//     login and health; worker can read, order and create a fill draft;
//     it cannot replace the seed, change templates, save edits, mark
//     posted or unpost)
// Expected statuses: 401 anonymous (unauthenticated), 403 authenticated
// but forbidden, 404 for cross-scope resources (indistinguishable from
// missing — no oracle). Every denial must carry no review/reply text,
// author labels, ids of another business or internal fields.
// Synthetic data only; real database; no production code changed.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { Actor } from "@/domain/auth/can";
import { guardRoute } from "@/domain/auth/session";
import { createFillDraft, saveReplyEdit } from "@/domain/reply/draft";
import { markPosted, readPostedHistory, readPostedState, unpost } from "@/domain/posted/marks";
import { readQueue } from "@/domain/ordering/queue";
import { importSeed } from "@/domain/seed/import";
import { listReviews } from "@/domain/seed/list";
import { PrismaClient } from "@/generated/prisma/client";

import { testClient, truncateAll } from "./helpers/db";

const FIXTURE_PATH = path.resolve("fixtures/seed-reviews.synthetic.json");
const SEED_DEPS = { maxReviews: 500 };

let prisma: PrismaClient;
let businessA: string;
let businessB: string;
let operatorA: Extract<Actor, { kind: "operator" }>;
let operatorB: Extract<Actor, { kind: "operator" }>;
let worker: Actor;
let anonymous: Actor;
let fixtureRaw: unknown;
// Leak sentinels taken from the synthetic fixture: no denial message,
// envelope or payload may carry any of these.
let leakSentinels: string[] = [];

let reviewA1: string; // operator-A's review synthetic-001 (has a saved reply)
let reviewA2: string; // operator-A's review synthetic-002 (no draft yet)
let draftA1: string; // operator-A's LATEST draft on reviewA1 (saved edit, v2)
let draftAVersion: number;

function readFixture(): unknown {
  return JSON.parse(readFileSync(FIXTURE_PATH, "utf8")) as unknown;
}

/** Assert a domain rejection: expected status, and no sentinel data in
 * the message — plus no stack-trace markers (§S1: generic errors). */
async function expectDenied(promise: Promise<unknown>, status: number): Promise<void> {
  let caught: unknown;
  await promise.then(
    () => {
      caught = null;
    },
    (error) => {
      caught = error;
    },
  );
  expect(caught, `expected a ${status} rejection, got resolution`).not.toBeNull();
  const error = caught as { status?: number; message?: string };
  expect(error.status, `expected status ${status}`).toBe(status);
  const message = error.message ?? "";
  for (const sentinel of leakSentinels) {
    expect(message, `denial message leaks fixture data`).not.toContain(sentinel);
  }
  expect(message).not.toMatch(/\n\s+at\s|\bError:|\.ts:\d+/);
  expect(message).not.toContain(businessA);
  expect(message).not.toContain(businessB);
}

/** Assert a guardRoute denial: expected status and a data-free envelope. */
async function expectRouteDenied(
  action: Parameters<typeof guardRoute>[0],
  actor: Actor,
  status: number,
): Promise<void> {
  const response = await guardRoute(action, "review", async () => Response.json({ ok: true }), {
    resolveActor: async () => actor,
    getDb: () => prisma,
  });
  expect(response.status).toBe(status);
  const body = await response.text();
  for (const sentinel of leakSentinels) {
    expect(body).not.toContain(sentinel);
  }
  expect(body).not.toContain(businessA);
  expect(body).not.toContain(businessB);
  expect(body).not.toMatch(/\n\s+at\s|\bError:|\.ts:\d+/);
  const parsed = JSON.parse(body) as { code?: unknown; message?: unknown };
  expect(typeof parsed.code).toBe("string");
  expect(typeof parsed.message).toBe("string");
}

beforeAll(() => {
  prisma = testClient();
  fixtureRaw = readFixture();
  const parsed = fixtureRaw as {
    reviews: Array<{ text: string; authorLabel: string }>;
  };
  leakSentinels = [
    ...new Set(parsed.reviews.flatMap((review) => [review.text, review.authorLabel])),
  ].filter((value) => value.length >= 8);
});

beforeEach(async () => {
  await truncateAll(prisma);
  const a = await prisma.business.create({
    data: { id: randomUUID(), name: "Synthetic Matrix Business A" },
  });
  const b = await prisma.business.create({
    data: { id: randomUUID(), name: "Synthetic Matrix Business B" },
  });
  businessA = a.id;
  businessB = b.id;
  operatorA = { kind: "operator", actorId: randomUUID(), businessId: businessA };
  operatorB = { kind: "operator", actorId: randomUUID(), businessId: businessB };
  worker = { kind: "worker", actorId: randomUUID(), businessId: businessA };
  anonymous = { kind: "anonymous" };

  // operator-A loads the fixture and holds a saved reply on synthetic-001
  // (the mark/unpost and cross-operator rows need a real draft + mark);
  // operator-B loads the same fixture under their own business.
  await importSeed(prisma, operatorA, fixtureRaw, SEED_DEPS);
  await importSeed(prisma, operatorB, fixtureRaw, SEED_DEPS);
  const review = await prisma.review.findFirstOrThrow({
    where: { businessId: businessA, seedReviewId: "synthetic-001" },
  });
  reviewA1 = review.id;
  const review2 = await prisma.review.findFirstOrThrow({
    where: { businessId: businessA, seedReviewId: "synthetic-002" },
  });
  reviewA2 = review2.id;
  const filled = await createFillDraft(prisma, operatorA, reviewA1);
  await saveReplyEdit(prisma, operatorA, filled.draft.id, 1, "Synthetic matrix saved reply.");
  // Versions append: the saved edit is a new row, so the mark/unpost rows
  // target the LATEST draft and its version (the rd-f4 pattern marks the
  // filled v1; this matrix keeps a saved edit to prove cross-operator
  // overwrites fail against real stored text).
  const latest = await prisma.replyDraft.findFirstOrThrow({
    where: { reviewId: reviewA1 },
    orderBy: { version: "desc" },
  });
  draftA1 = latest.id;
  draftAVersion = latest.version;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("anonymous denials — only login and health are reachable (S1, X-SEC1)", () => {
  it("anonymous cannot read the review list (401, no data in the error)", async () => {
    await expectDenied(listReviews(prisma, anonymous), 401);
  });

  it("anonymous cannot read the queue (401, no data in the error)", async () => {
    await expectDenied(readQueue(prisma, anonymous, "unanswered"), 401);
  });

  it("anonymous cannot replace the seed (401, no data in the error)", async () => {
    await expectDenied(importSeed(prisma, anonymous, fixtureRaw, SEED_DEPS), 401);
    await expect(prisma.review.count()).resolves.toBeGreaterThan(0); // nothing written
  });

  it("anonymous cannot create a fill draft (401, no data in the error)", async () => {
    await expectDenied(createFillDraft(prisma, anonymous, reviewA2), 401);
  });

  it("anonymous cannot save a reply edit (401, no data in the error)", async () => {
    await expectDenied(
      saveReplyEdit(prisma, anonymous, draftA1, draftAVersion, "Synthetic attempt."),
      401,
    );
  });

  it("anonymous cannot mark posted (401, no data in the error)", async () => {
    await expectDenied(
      markPosted(prisma, anonymous, draftA1, draftAVersion, { confirmed: true }),
      401,
    );
  });

  it("anonymous cannot unpost (401, no data in the error)", async () => {
    await expectDenied(
      unpost(prisma, anonymous, draftA1, draftAVersion, randomUUID(), "Synthetic attempt."),
      401,
    );
  });

  it("anonymous cannot read posted state or history (401, no data in the error)", async () => {
    await expectDenied(readPostedState(prisma, anonymous, reviewA1), 401);
    await expectDenied(readPostedHistory(prisma, anonymous, reviewA1), 401);
  });

  it("guardRoute answers anonymous with 401 and a data-free envelope on every action (X-SEC1)", async () => {
    for (const action of [
      "read_reviews",
      "replace_seed",
      "read_templates",
      "write_templates",
      "create_fill_draft",
      "save_reply_edit",
      "mark_posted",
      "unpost",
      "read_audit",
    ] as const) {
      await expectRouteDenied(action, anonymous, 401);
    }
  });
});

describe("worker denials and documented grants (PILOT_SPEC §Roles, S1, X-SEC1)", () => {
  it("worker cannot replace the seed (403, no data in the error)", async () => {
    await expectDenied(importSeed(prisma, worker, fixtureRaw, SEED_DEPS), 403);
  });

  it("worker cannot save a reply edit (403, no data in the error)", async () => {
    await expectDenied(
      saveReplyEdit(prisma, worker, draftA1, draftAVersion, "Synthetic attempt."),
      403,
    );
  });

  it("worker cannot mark posted (403, no data in the error)", async () => {
    await expectDenied(
      markPosted(prisma, worker, draftA1, draftAVersion, { confirmed: true }),
      403,
    );
    await expect(prisma.postedMark.count()).resolves.toBe(0);
  });

  it("worker cannot unpost (403, no data in the error)", async () => {
    await expectDenied(
      unpost(prisma, worker, draftA1, draftAVersion, randomUUID(), "Synthetic attempt."),
      403,
    );
  });

  it("guardRoute denies worker write_templates with 403 and a data-free envelope (G7: no writer path exists yet)", async () => {
    await expectRouteDenied("write_templates", worker, 403);
  });

  it("guardRoute denies worker read_audit with 403 and a data-free envelope (the audit trail is not a worker grant)", async () => {
    await expectRouteDenied("read_audit", worker, 403);
  });

  it("worker can read the review list and queue (documented grant — the matrix cannot pass by over-denying)", async () => {
    await expect(listReviews(prisma, worker)).resolves.toHaveLength(8);
    await expect(readQueue(prisma, worker, "unanswered")).resolves.toHaveLength(7);
  });

  it("worker can read posted state and history (the read grant covers the review record, whose statuses include posted)", async () => {
    // Mark first as the operator, then read as the worker.
    await markPosted(prisma, operatorA, draftA1, draftAVersion, { confirmed: true });
    const state = await readPostedState(prisma, worker, reviewA1);
    expect(state.latestMarkStatus).toBe("posted");
    await expect(readPostedHistory(prisma, worker, reviewA1)).resolves.toHaveLength(1);
  });

  it("worker can create a fill draft (documented grant)", async () => {
    const filled = await createFillDraft(prisma, worker, reviewA2);
    expect(filled.created).toBe(true);
  });

  it("guardRoute denies mark_posted against any resource but posted_mark, even for the operator (scope is checked, not assumed — S1 can(actor, action, resource))", async () => {
    await expectRouteDenied("mark_posted", operatorA, 403); // resource "review"
  });
});

describe("cross-operator denials — indistinguishable from missing, nothing written (ADR-003, X-SEC1)", () => {
  it("operator-B's review list and queue carry none of operator-A's reviews", async () => {
    const rowsB = await listReviews(prisma, operatorB);
    const queueB = await readQueue(prisma, operatorB, "all");
    const aIds = new Set((await listReviews(prisma, operatorA)).map((review) => review.id));
    // Both businesses loaded the same fixture, so B's rows legitimately
    // hold the fixture texts; what must never appear is any id or
    // business scope belonging to A.
    for (const row of [...rowsB, ...queueB]) {
      expect(aIds.has(row.id)).toBe(false);
      const payload = JSON.stringify(row);
      expect(payload).not.toContain(businessA);
      expect(payload).not.toContain(reviewA1);
      expect(payload).not.toContain(draftA1);
    }
    expect(rowsB).toHaveLength(8); // B's own fixture copy, not A's
  });

  it("operator-B cannot read operator-A's posted state or history (404, indistinguishable, no data)", async () => {
    await markPosted(prisma, operatorA, draftA1, draftAVersion, { confirmed: true });
    await expectDenied(readPostedState(prisma, operatorB, reviewA1), 404);
    await expectDenied(readPostedHistory(prisma, operatorB, reviewA1), 404);
  });

  it("operator-B cannot mark operator-A's draft as posted (404, no data, no row written)", async () => {
    const before = await prisma.postedMark.count();
    await expectDenied(
      markPosted(prisma, operatorB, draftA1, draftAVersion, { confirmed: true }),
      404,
    );
    await expect(prisma.postedMark.count()).resolves.toBe(before);
  });

  it("operator-B cannot unpost operator-A's mark (404, no data, no row written)", async () => {
    const posted = await markPosted(prisma, operatorA, draftA1, draftAVersion, { confirmed: true });
    const before = await prisma.postedMark.count();
    await expectDenied(
      unpost(prisma, operatorB, draftA1, draftAVersion, posted.id, "Synthetic attempt."),
      404,
    );
    await expect(prisma.postedMark.count()).resolves.toBe(before);
  });

  it("operator-B cannot save an edit to operator-A's draft (404, no data)", async () => {
    await expectDenied(
      saveReplyEdit(prisma, operatorB, draftA1, draftAVersion, "Synthetic overwrite attempt."),
      404,
    );
    const stored = await prisma.replyDraft.findUniqueOrThrow({ where: { id: draftA1 } });
    expect(stored.text).toBe("Synthetic matrix saved reply.");
  });

  it("operator-B cannot fill a draft on operator-A's review (404, no data)", async () => {
    await expectDenied(createFillDraft(prisma, operatorB, reviewA2), 404);
  });

  it("a worker of business-A cannot see operator-B's reviews (scoped read, X-SEC1)", async () => {
    const rows = await listReviews(prisma, worker);
    const bIds = new Set((await listReviews(prisma, operatorB)).map((review) => review.id));
    for (const row of rows) {
      expect(bIds.has(row.id)).toBe(false);
    }
  });
});
