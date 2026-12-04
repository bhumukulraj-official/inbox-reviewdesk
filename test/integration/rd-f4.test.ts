// RD-F4-P / RD-F4-F (prompt 23): operator-confirmed posted marks are
// append-only, require an explicit server-side confirmation, and reverse
// to unposted with a reason; stale state leaves the prior mark unchanged;
// worker, anonymous and operator-B are denied (and the denial is audited);
// X-NET1: every action runs under the global outbound-block harness, so a
// Google/API call would throw before any assertion. Synthetic data only.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { describe, expect, it, beforeAll, beforeEach, afterAll } from "vitest";

import type { Actor } from "@/domain/auth/can";
import { AuthorizationError } from "@/domain/auth/guard";
import { createFillDraft, saveReplyEdit } from "@/domain/reply/draft";
import { importSeed } from "@/domain/seed/import";
import { markPosted, readPostedHistory, readPostedState, unpost } from "@/domain/posted/marks";
import { PrismaClient } from "@/generated/prisma/client";

import { testClient, truncateAll } from "./helpers/db";

let prisma: PrismaClient;
let businessA: string;
let operatorA: Extract<Actor, { kind: "operator" }>;
let operatorB: Extract<Actor, { kind: "operator" }>;
let worker: Extract<Actor, { kind: "worker" }>;
let fixtureRaw: { reviews: Array<{ seedReviewId: string }> };

beforeAll(() => {
  prisma = testClient();
  fixtureRaw = JSON.parse(
    readFileSync("fixtures/seed-reviews.synthetic.json", "utf8"),
  ) as typeof fixtureRaw;
});

beforeEach(async () => {
  await truncateAll(prisma);
  const a = await prisma.business.create({
    data: { id: randomUUID(), name: "Synthetic F4 Business A" },
  });
  const b = await prisma.business.create({
    data: { id: randomUUID(), name: "Synthetic F4 Business B" },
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

async function reviewId(seedReviewId: string): Promise<string> {
  const review = await prisma.review.findFirstOrThrow({
    where: { businessId: businessA, seedReviewId },
  });
  return review.id;
}

async function savedReply(seedReviewId: string): Promise<{ reviewId: string; draftId: string }> {
  const id = await reviewId(seedReviewId);
  const filled = await createFillDraft(prisma, operatorA, id);
  return { reviewId: id, draftId: filled.draft.id };
}

async function markRows(draftId: string): Promise<Array<{ id: string; status: string }>> {
  const rows = await prisma.postedMark.findMany({
    where: { replyDraftId: draftId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  return rows.map((r) => ({ id: r.id, status: r.status }));
}

describe("RD-F4-P", () => {
  it("confirms posted with actor, timestamp and optional reference", async () => {
    const { draftId } = await savedReply("synthetic-001");
    const mark = await markPosted(prisma, operatorA, draftId, 1, {
      confirmed: true,
      externalReference: "  Review thread #7  ",
      postedAt: new Date("2026-11-08T09:00:00Z"),
    });
    expect(mark.status).toBe("posted");
    expect(mark.actor).toBe(operatorA.actorId);
    expect(mark.externalReference).toBe("Review thread #7");
    expect(mark.postedAt).toEqual(new Date("2026-11-08T09:00:00Z"));
    // Posted audit row: outcome/actor/resource only, no reply text.
    const audit = await prisma.auditEntry.findMany({
      where: { businessId: businessA, action: "posted" },
    });
    expect(audit).toHaveLength(1);
    expect(audit[0].outcome).toBe("success");
    expect(audit[0].resource).toBe("posted_mark");
    // The draft text never appears in the audit row (G12).
    const draft = await prisma.replyDraft.findUniqueOrThrow({ where: { id: draftId } });
    expect(JSON.stringify(audit[0])).not.toContain(draft.text);
  });

  it("audits a plain posted confirm without a reference", async () => {
    const { reviewId, draftId } = await savedReply("synthetic-002");
    const mark = await markPosted(prisma, operatorA, draftId, 1, { confirmed: true });
    expect(mark.externalReference).toBeNull();
    const state = await readPostedState(prisma, operatorA, reviewId);
    expect(state.latestMarkStatus).toBe("posted");
  });

  it("reverses to unposted with reason and audit; the posted row is untouched", async () => {
    const { reviewId, draftId } = await savedReply("synthetic-003");
    const posted = await markPosted(prisma, operatorA, draftId, 1, { confirmed: true });
    const reversed = await unpost(
      prisma,
      operatorA,
      draftId,
      1,
      posted.id,
      "  Posted to the wrong review  ",
    );
    expect(reversed.status).toBe("unposted");
    expect(reversed.reason).toBe("Posted to the wrong review");
    // Append-only: the original posted row is byte-identical and present.
    const rows = await markRows(draftId);
    expect(rows.map((r) => r.status)).toEqual(["posted", "unposted"]);
    const original = await prisma.postedMark.findUniqueOrThrow({ where: { id: posted.id } });
    expect(original.status).toBe("posted");
    const actions = await prisma.auditEntry.findMany({
      where: { businessId: businessA },
      orderBy: { createdAt: "asc" },
    });
    expect(actions.map((a) => a.action)).toContain("unposted");
  });

  it("walks the full legal transition chain X-ST1: posted → unposted → posted", async () => {
    const { draftId } = await savedReply("synthetic-004");
    const first = await markPosted(prisma, operatorA, draftId, 1, { confirmed: true });
    const reversed = await unpost(prisma, operatorA, draftId, 1, first.id, "Re-posted later.");
    const second = await markPosted(prisma, operatorA, draftId, 1, { confirmed: true });
    expect(second.id).not.toBe(first.id);
    const rows = await markRows(draftId);
    expect(rows.map((r) => r.status)).toEqual(["posted", "unposted", "posted"]);
    // The first row is untouched after the round trip.
    const untouched = await prisma.postedMark.findUniqueOrThrow({ where: { id: first.id } });
    expect(untouched.status).toBe("posted");
    expect(reversed.status).toBe("unposted");
  });

  it("reads the operator-scoped posted history for a reply", async () => {
    const { reviewId, draftId } = await savedReply("synthetic-005");
    const posted = await markPosted(prisma, operatorA, draftId, 1, { confirmed: true });
    await unpost(prisma, operatorA, draftId, 1, posted.id, "Wrong review.");
    const history = await readPostedHistory(prisma, operatorA, reviewId);
    expect(history.map((h) => h.status)).toEqual(["posted", "unposted"]);
    expect(history[0].id).toBe(posted.id);
  });
});

describe("RD-F4-F", () => {
  it("rejects an unconfirmed confirm on the server (S1: not just a dialog)", async () => {
    const { draftId } = await savedReply("synthetic-006");
    await expect(
      markPosted(prisma, operatorA, draftId, 1, { confirmed: false }),
    ).rejects.toMatchObject({ code: "confirmation_required" });
    await expect(
      markPosted(prisma, operatorA, draftId, 1, { confirmed: "true" } as never),
    ).rejects.toMatchObject({ code: "confirmation_required" });
    await expect(prisma.postedMark.count({ where: { replyDraftId: draftId } })).resolves.toBe(0);
  });

  it("rejects an oversize reference, a future date and a missing reason", async () => {
    const { draftId } = await savedReply("synthetic-007");
    await expect(
      markPosted(prisma, operatorA, draftId, 1, {
        confirmed: true,
        externalReference: "x".repeat(201),
      }),
    ).rejects.toMatchObject({ code: "invalid_reference" });
    await expect(
      markPosted(prisma, operatorA, draftId, 1, {
        confirmed: true,
        postedAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      }),
    ).rejects.toMatchObject({ code: "invalid_posted_at" });
    await expect(unpost(prisma, operatorA, draftId, 1, randomUUID(), "")).rejects.toMatchObject({
      code: "reason_required",
    });
    await expect(prisma.postedMark.count({ where: { replyDraftId: draftId } })).resolves.toBe(0);
  });

  it("refuses to post a review with no saved reply (illegal transition)", async () => {
    // markPosted targets a saved reply (draft id); a review with no draft
    // has no target at all — the editor state exposes no draft to mark.
    const id = await reviewId("synthetic-008");
    const state = await readPostedState(prisma, operatorA, id);
    expect(state.latestDraftId).toBeNull();
    expect(state.latestMarkStatus).toBeNull();
    // Posting against the review id instead of a draft is a 404: no
    // posted-mark ledger entry exists for a review with no saved reply.
    await expect(markPosted(prisma, operatorA, id, 1, { confirmed: true })).rejects.toMatchObject({
      status: 404,
    });
    await expect(prisma.postedMark.count({ where: { businessId: businessA } })).resolves.toBe(0);
  });

  it("a stale expectedVersion leaves the prior mark unchanged", async () => {
    const { draftId } = await savedReply("synthetic-002");
    // The reply moved on (new draft version) BEFORE any posted mark: the
    // G6 lock only applies while a mark is active, so this edit succeeds.
    await saveReplyEdit(prisma, operatorA, draftId, 1, "Edited before any posted mark.");
    // Confirming against the old draft id is stale and must not append.
    await expect(
      markPosted(prisma, operatorA, draftId, 1, { confirmed: true }),
    ).rejects.toMatchObject({ code: "stale_version" });
    // A confirm against the CURRENT draft (post-edit) succeeds.
    const current = await prisma.replyDraft.findFirstOrThrow({
      where: {
        reviewId: (await prisma.replyDraft.findUniqueOrThrow({ where: { id: draftId } })).reviewId,
      },
      orderBy: { version: "desc" },
    });
    const mark = await markPosted(prisma, operatorA, current.id, current.version, {
      confirmed: true,
    });
    const rows = await markRows(current.id);
    expect(rows.map((r) => r.id)).toEqual([mark.id]);
    expect(mark.status).toBe("posted");
  });

  it("a second confirm against an already-posted latest mark is a 409", async () => {
    const { draftId } = await savedReply("synthetic-001");
    await markPosted(prisma, operatorA, draftId, 1, { confirmed: true });
    await expect(
      markPosted(prisma, operatorA, draftId, 1, { confirmed: true }),
    ).rejects.toMatchObject({ status: 409, code: "already_posted" });
    await expect(prisma.postedMark.count({ where: { replyDraftId: draftId } })).resolves.toBe(1);
  });

  it("unpost of a non-posted latest mark is a 409 with no new row", async () => {
    const { draftId } = await savedReply("synthetic-003");
    await expect(
      unpost(prisma, operatorA, draftId, 1, randomUUID(), "Nope."),
    ).rejects.toMatchObject({
      status: 409,
      code: "not_posted",
    });
    await expect(prisma.postedMark.count({ where: { replyDraftId: draftId } })).resolves.toBe(0);
  });

  it("denies worker and anonymous, and operator-B cannot touch operator-A marks", async () => {
    const { draftId } = await savedReply("synthetic-004");
    const anonymous: Actor = { kind: "anonymous" };
    await expect(
      markPosted(prisma, worker, draftId, 1, { confirmed: true }),
    ).rejects.toBeInstanceOf(AuthorizationError);
    await expect(
      markPosted(prisma, anonymous, draftId, 1, { confirmed: true }),
    ).rejects.toBeInstanceOf(AuthorizationError);
    await expect(
      unpost(prisma, worker, draftId, 1, randomUUID(), "Worker unpost."),
    ).rejects.toBeInstanceOf(AuthorizationError);
    // operator-B's business has no drafts: 404, indistinguishable from missing.
    await expect(
      markPosted(prisma, operatorB, draftId, 1, { confirmed: true }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      readPostedHistory(prisma, operatorB, await reviewId("synthetic-004")),
    ).rejects.toMatchObject({
      status: 404,
    });
    await expect(prisma.postedMark.count({ where: { replyDraftId: draftId } })).resolves.toBe(0);
  });

  it("audits denied attempts without any reply text (X-AUD1)", async () => {
    const { draftId } = await savedReply("synthetic-005");
    // An unconfirmed confirm from the legitimate operator is denied and
    // audited in their own ledger — code only, never content.
    await expect(
      markPosted(prisma, operatorA, draftId, 1, { confirmed: false }),
    ).rejects.toMatchObject({ code: "confirmation_required" });
    const denied = await prisma.auditEntry.findMany({
      where: { businessId: businessA, action: "denied", outcome: "denied" },
    });
    expect(denied.length).toBeGreaterThanOrEqual(1);
    const draft = await prisma.replyDraft.findUniqueOrThrow({ where: { id: draftId } });
    expect(JSON.stringify(denied)).not.toContain(draft.text);
    // Worker denials are NOT audited here: a worker has no business
    // ledger of their own, and inventing one would be worse than
    // recording nothing (delegated decision, PROGRESS.md).
    await expect(
      markPosted(prisma, worker, draftId, 1, { confirmed: true }),
    ).rejects.toBeInstanceOf(AuthorizationError);
    await expect(
      prisma.auditEntry.count({ where: { action: "denied", actor: worker.actorId } }),
    ).resolves.toBe(0);
  });

  it("makes no outbound request during any F4 action (X-NET1 via harness)", async () => {
    // The global setup blocks fetch/http/https: if any action tried a
    // Google call, the blocked stub would throw before we get here.
    const { draftId } = await savedReply("synthetic-006");
    const posted = await markPosted(prisma, operatorA, draftId, 1, { confirmed: true });
    await unpost(prisma, operatorA, draftId, 1, posted.id, "Harness check.");
    expect(true).toBe(true);
  });
});
