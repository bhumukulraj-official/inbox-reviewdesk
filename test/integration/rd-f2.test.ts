// RD-F2-P / RD-F2-F (prompt 21): the unanswered-first queue with
// deterministic ties, positions and text status; a constant number of
// queries regardless of review count; worker reads, status changes denied;
// invalid view parameters map to a 400 envelope. Synthetic data only.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { Actor } from "@/domain/auth/can";
import { HttpError, mapErrorToResponse } from "@/lib/errors";
import { importSeed } from "@/domain/seed/import";
import { readQueue } from "@/domain/ordering/queue";
import { PrismaClient } from "@/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

import { testClient, truncateAll } from "./helpers/db";

let prisma: PrismaClient;
let businessA: string;
let operatorA: Extract<Actor, { kind: "operator" }>;
let operatorB: Extract<Actor, { kind: "operator" }>;
let worker: Actor;
let fixtureRaw: unknown;

beforeAll(() => {
  prisma = testClient();
  fixtureRaw = JSON.parse(readFileSync("fixtures/seed-reviews.synthetic.json", "utf8")) as unknown;
});

beforeEach(async () => {
  await truncateAll(prisma);
  const a = await prisma.business.create({
    data: { id: randomUUID(), name: "Synthetic F2 Business A" },
  });
  const b = await prisma.business.create({
    data: { id: randomUUID(), name: "Synthetic F2 Business B" },
  });
  businessA = a.id;
  operatorA = { kind: "operator", actorId: randomUUID(), businessId: businessA };
  operatorB = { kind: "operator", actorId: randomUUID(), businessId: b.id };
  worker = { kind: "worker", actorId: randomUUID(), businessId: businessA };
  await importSeed(prisma, operatorA, fixtureRaw, { maxReviews: 500 });
});

afterAll(async () => {
  await prisma.$disconnect();
});

/** Creates the F3-shaped evidence a review needs for a posted/unposted
 *  mark (template → draft → mark) so RD-03's mark branch is exercised. */
async function markReview(seedReviewId: string, markStatus: "posted" | "unposted"): Promise<void> {
  const review = await prisma.review.findFirstOrThrow({
    where: { businessId: businessA, seedReviewId },
  });
  // Reuse the approved template the fixture import already stored for
  // this rating (one approved per business+rating is a DB invariant).
  const template =
    (await prisma.replyTemplate.findFirst({
      where: { businessId: businessA, rating: review.rating, status: "approved" },
    })) ??
    (await prisma.replyTemplate.create({
      data: {
        id: randomUUID(),
        businessId: businessA,
        rating: review.rating,
        version: 1,
        body: "Synthetic ordering-test template.",
        variables: ["authorLabel", "businessName"],
        approvedBy: "synthetic-fixture",
      },
    }));
  // Marks accumulate on the newest draft version (ADR-004: unpost writes
  // a new row against the same draft, never a second v1).
  const draft =
    (await prisma.replyDraft.findFirst({
      where: { reviewId: review.id },
      orderBy: { version: "desc" },
    })) ??
    (await prisma.replyDraft.create({
      data: {
        id: randomUUID(),
        businessId: businessA,
        reviewId: review.id,
        templateId: template.id,
        templateVersion: 1,
        text: "Synthetic ordering-test reply.",
        editedBy: "ordering-test",
        version: 1,
      },
    }));
  await prisma.postedMark.create({
    data: {
      id: randomUUID(),
      businessId: businessA,
      replyDraftId: draft.id,
      status: markStatus,
      ...(markStatus === "unposted" ? { reason: "Synthetic reversal reason." } : {}),
      postedAt: new Date("2026-11-08T09:00:00Z"),
      // Explicit, increasing row times keep "latest mark wins"
      // deterministic even when both rows land in the same millisecond.
      createdAt:
        markStatus === "posted"
          ? new Date("2026-11-08T09:00:00Z")
          : new Date("2026-11-08T09:01:00Z"),
      actor: "ordering-test",
    },
  });
}

describe("RD-F2-P", () => {
  it("orders unanswered-first with deterministic ties and text status", async () => {
    const queue = await readQueue(prisma, operatorA, "unanswered");
    // Fixture: 007 is answered (status); the rest unanswered. Equal
    // timestamps 004/005/006 fall back to seedReviewId ascending.
    expect(queue.map((entry) => entry.seedReviewId)).toEqual([
      "synthetic-001",
      "synthetic-002",
      "synthetic-003",
      "synthetic-004",
      "synthetic-005",
      "synthetic-006",
      "synthetic-008",
    ]);
    expect(queue.map((entry) => entry.position)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(queue.every((entry) => entry.statusLabel === "Unanswered")).toBe(true);
    expect(queue.every((entry) => entry.answered === false)).toBe(true);
  });

  it("treats a posted mark as answered and keeps it in the history view", async () => {
    await markReview("synthetic-002", "posted");
    const unanswered = await readQueue(prisma, operatorA, "unanswered");
    expect(unanswered.map((entry) => entry.seedReviewId)).not.toContain("synthetic-002");
    expect(unanswered).toHaveLength(6);

    const all = await readQueue(prisma, operatorA, "all");
    expect(all).toHaveLength(8);
    const byId = new Map(all.map((entry) => [entry.seedReviewId, entry]));
    expect(byId.get("synthetic-002")?.statusLabel).toBe("Answered");
    expect(byId.get("synthetic-007")?.statusLabel).toBe("Answered");
    // Answered group trails the unanswered group, oldest reviewedAt first:
    // 007 (2026-11-01) before 002 (2026-11-03).
    const answeredPositions = all
      .filter((entry) => entry.answered)
      .map((entry) => [entry.seedReviewId, entry.position] as const);
    expect(answeredPositions).toEqual([
      ["synthetic-007", 7],
      ["synthetic-002", 8],
    ]);
  });

  it("an unposted latest mark does not answer the review", async () => {
    await markReview("synthetic-003", "posted");
    await markReview("synthetic-003", "unposted");
    // The later unposted row wins (latest mark), so 003 stays unanswered.
    const queue = await readQueue(prisma, operatorA, "unanswered");
    expect(queue.map((entry) => entry.seedReviewId)).toContain("synthetic-003");
  });

  it("issues a constant number of queries regardless of review count", async () => {
    const testUrl = process.env.DATABASE_URL_TEST;
    expect(testUrl).toBeTruthy();
    const queries: unknown[] = [];
    const loggingClient = new PrismaClient({
      adapter: new PrismaPg({ connectionString: testUrl as string }),
      log: [{ emit: "event", level: "query" }],
    });
    loggingClient.$on("query", (event) => queries.push(event));
    try {
      const eight = await readQueue(loggingClient, operatorA, "all");
      expect(eight).toHaveLength(8);
      const countForEight = queries.length;
      expect(countForEight).toBeGreaterThan(0);

      // A second business with a single review must cost the same queries.
      const solo = await prisma.business.create({
        data: { id: randomUUID(), name: "Synthetic F2 Solo Business" },
      });
      await prisma.review.create({
        data: {
          id: randomUUID(),
          businessId: solo.id,
          seedReviewId: "solo-001",
          seedVersion: 1,
          sourceLabel: "synthetic",
          locationLabel: "Solo Location (synthetic)",
          rating: 4,
          authorLabel: "Synthetic Solo Author",
          text: "Synthetic solo review.",
          reviewedAt: new Date("2026-11-01T00:00:00Z"),
        },
      });
      queries.length = 0;
      const one = await readQueue(
        loggingClient,
        { kind: "operator", actorId: randomUUID(), businessId: solo.id },
        "all",
      );
      expect(one).toHaveLength(1);
      // Constant query shape: no N+1 as the review count grows.
      expect(queries.length).toBe(countForEight);
      expect(countForEight).toBeLessThanOrEqual(4);
    } finally {
      await loggingClient.$disconnect();
    }
  });
});

describe("RD-F2-F", () => {
  it("maps an invalid view parameter to a 400 envelope", async () => {
    let caught: unknown;
    try {
      await readQueue(prisma, operatorA, "everything");
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(HttpError);
    const response = mapErrorToResponse(caught);
    expect(response.status).toBe(400);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.code).toBe("invalid_view");
    // The prior ordering is untouched by the rejected read.
    await expect(readQueue(prisma, operatorA, "unanswered")).resolves.toHaveLength(7);
  });

  it("denies anonymous reads and scopes operator-B to their own queue", async () => {
    await expect(readQueue(prisma, { kind: "anonymous" }, "all")).rejects.toMatchObject({
      status: 401,
    });
    await expect(readQueue(prisma, operatorB, "all")).resolves.toHaveLength(0);
    await expect(readQueue(prisma, operatorA, "all")).resolves.toHaveLength(8);
  });

  it("lets the worker read the queue but never change status", async () => {
    await expect(readQueue(prisma, worker, "unanswered")).resolves.toHaveLength(7);
    // The capability matrix grants the worker no status-changing action.
    const { can } = await import("@/domain/auth/can");
    expect(can(worker, "mark_posted", "posted_mark")).toBe(false);
    expect(can(worker, "unpost", "posted_mark")).toBe(false);
    expect(can(worker, "save_reply_edit")).toBe(false);
  });

  it("seed replay adds no duplicate queue entries (X-ST3)", async () => {
    await importSeed(prisma, operatorA, fixtureRaw, { maxReviews: 500 });
    const queue = await readQueue(prisma, operatorA, "all");
    expect(queue).toHaveLength(8);
    const unique = new Set(queue.map((entry) => entry.id));
    expect(unique.size).toBe(8);
  });
});
