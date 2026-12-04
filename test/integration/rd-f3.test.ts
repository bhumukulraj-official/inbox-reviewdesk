// RD-F3-P / RD-F3-F (prompt 22): template fill creates version 1 from the
// active template for the review's rating (operator or worker); operator
// edits create the next version and preserve prior drafts; stale writes
// return 409; the version cap and the posted lock (G6) are enforced;
// cross-operator and anonymous access is denied; no partial draft ever
// exists; audit rows carry reply-edit events without reply text.
// Synthetic data only.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { z } from "zod";

import type { Actor } from "@/domain/auth/can";
import { AuthorizationError } from "@/domain/auth/guard";
import { StaleVersionError } from "@/domain/reply/assert-version";
import { createFillDraft, saveReplyEdit } from "@/domain/reply/draft";
import { importSeed } from "@/domain/seed/import";
import { PrismaClient } from "@/generated/prisma/client";

import { testClient, truncateAll } from "./helpers/db";

let prisma: PrismaClient;
let businessA: string;
let operatorA: Extract<Actor, { kind: "operator" }>;
let operatorB: Extract<Actor, { kind: "operator" }>;
let worker: Extract<Actor, { kind: "worker" }>;
let fixtureRaw: { reviews: Array<{ seedReviewId: string; rating: number; authorLabel: string }> };

beforeAll(() => {
  prisma = testClient();
  fixtureRaw = JSON.parse(
    readFileSync("fixtures/seed-reviews.synthetic.json", "utf8"),
  ) as typeof fixtureRaw;
});

beforeEach(async () => {
  await truncateAll(prisma);
  const a = await prisma.business.create({
    data: { id: randomUUID(), name: "Synthetic F3 Business A" },
  });
  const b = await prisma.business.create({
    data: { id: randomUUID(), name: "Synthetic F3 Business B" },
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

async function addMark(replyDraftId: string, status: "posted" | "unposted"): Promise<void> {
  await prisma.postedMark.create({
    data: {
      id: randomUUID(),
      businessId: businessA,
      replyDraftId,
      status,
      ...(status === "unposted" ? { reason: "Synthetic reversal reason." } : {}),
      postedAt: new Date("2026-11-08T09:00:00Z"),
      createdAt:
        status === "posted" ? new Date("2026-11-08T09:00:00Z") : new Date("2026-11-08T09:05:00Z"),
      actor: "rd-f3-test",
    },
  });
}

describe("RD-F3-P", () => {
  it("fills version 1 from the active template for every rating 1–5", async () => {
    const seenRatings = new Set<number>();
    for (const entry of fixtureRaw.reviews) {
      const id = await reviewId(entry.seedReviewId);
      const result = await createFillDraft(prisma, operatorA, id);
      expect(result.created).toBe(true);
      expect(result.draft.version).toBe(1);
      expect(result.draft.templateVersion).toBe(1);
      // The filled text substituted both approved variables: the author
      // label and the business name appear, no placeholder braces remain.
      expect(result.draft.text).toContain(entry.authorLabel);
      expect(result.draft.text).toContain("Synthetic F3 Business A");
      expect(result.draft.text).not.toContain("{{");
      const template = await prisma.replyTemplate.findUniqueOrThrow({
        where: { id: result.draft.templateId },
      });
      expect(template.rating).toBe(entry.rating);
      seenRatings.add(entry.rating);
    }
    expect([...seenRatings].sort()).toEqual([1, 2, 3, 4, 5]);
  });

  it("a second fill is idempotent — same draft, no version two", async () => {
    const id = await reviewId("synthetic-001");
    const first = await createFillDraft(prisma, operatorA, id);
    const second = await createFillDraft(prisma, operatorA, id);
    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.draft.id).toBe(first.draft.id);
    await expect(prisma.replyDraft.count({ where: { reviewId: id } })).resolves.toBe(1);
  });

  it("an operator edit saves the exact text as the next version and keeps the prior one", async () => {
    const id = await reviewId("synthetic-004");
    const filled = await createFillDraft(prisma, worker, id); // worker fills
    const editedText = "Exact edit — café 日本語 <script>alert(1)</script> 🎉 trailing spaces  ";
    const edited = await saveReplyEdit(prisma, operatorA, filled.draft.id, 1, editedText);
    expect(edited.version).toBe(2);
    // Stored exactly as submitted — no trimming, no rewriting.
    expect(edited.text).toBe(editedText);
    const versions = await prisma.replyDraft.findMany({
      where: { reviewId: id },
      orderBy: { version: "asc" },
    });
    expect(versions).toHaveLength(2);
    expect(versions[0].text).toBe(filled.draft.text); // v1 preserved
    expect(versions[1].text).toBe(editedText);
    expect(versions[1].editedBy).toBe(operatorA.actorId);
  });

  it("writes reply_edit audit rows without reply text (X-AUD1)", async () => {
    const id = await reviewId("synthetic-005");
    const filled = await createFillDraft(prisma, operatorA, id);
    const secretEdit = "Synthetic secret edit fragment that must not be audited";
    await saveReplyEdit(prisma, operatorA, filled.draft.id, 1, secretEdit);
    const rows = await prisma.auditEntry.findMany({
      where: { businessId: businessA, action: "reply_edit" },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].outcome).toBe("success");
    expect(rows[0].resource).toBe("reply_draft");
    expect(JSON.stringify(rows[0])).not.toContain(secretEdit);
  });
});

describe("RD-F3-F", () => {
  it("a stale expected version returns 409 and creates no draft", async () => {
    const id = await reviewId("synthetic-006");
    const filled = await createFillDraft(prisma, operatorA, id);
    await expect(
      saveReplyEdit(prisma, operatorA, filled.draft.id, 99, "Stale write attempt."),
    ).rejects.toBeInstanceOf(StaleVersionError);
    // The draft was saved concurrently: expected 1, current 2.
    const current = await saveReplyEdit(prisma, operatorA, filled.draft.id, 1, "Concurrent edit.");
    expect(current.version).toBe(2);
    await expect(
      saveReplyEdit(prisma, operatorA, filled.draft.id, 1, "Losing writer."),
    ).rejects.toBeInstanceOf(StaleVersionError);
    await expect(prisma.replyDraft.count({ where: { reviewId: id } })).resolves.toBe(2);
  });

  it("enforces the version cap (RD-05) with a typed 409", async () => {
    const id = await reviewId("synthetic-008");
    const filled = await createFillDraft(prisma, operatorA, id);
    let current = filled.draft;
    for (let version = 2; version <= 3; version += 1) {
      current = await saveReplyEdit(
        prisma,
        operatorA,
        current.id,
        current.version,
        `Edit ${version}.`,
        {
          versionLimit: 3,
        },
      );
    }
    expect(current.version).toBe(3);
    await expect(
      saveReplyEdit(prisma, operatorA, current.id, 3, "One version too many.", { versionLimit: 3 }),
    ).rejects.toMatchObject({ status: 409, code: "version_limit_reached" });
    await expect(prisma.replyDraft.count({ where: { reviewId: id } })).resolves.toBe(3);
  });

  it("blocks edits while a posted mark is active and unblocks after unpost (G6)", async () => {
    const id = await reviewId("synthetic-002");
    const filled = await createFillDraft(prisma, operatorA, id);
    await addMark(filled.draft.id, "posted");
    await expect(
      saveReplyEdit(prisma, operatorA, filled.draft.id, 1, "Edit while posted."),
    ).rejects.toMatchObject({ status: 409, code: "posted_lock" });
    await expect(prisma.replyDraft.count({ where: { reviewId: id } })).resolves.toBe(1);
    // Unposting (a new append-only row) releases the lock.
    await addMark(filled.draft.id, "unposted");
    const edited = await saveReplyEdit(prisma, operatorA, filled.draft.id, 1, "Edit after unpost.");
    expect(edited.version).toBe(2);
  });

  it("a missing template is a configuration blocker with no partial draft", async () => {
    // operatorB's business has no templates at all.
    const lonely = await prisma.review.create({
      data: {
        id: randomUUID(),
        businessId: operatorB.businessId,
        seedReviewId: "lonely-001",
        seedVersion: 1,
        sourceLabel: "synthetic",
        locationLabel: "Lonely Location (synthetic)",
        rating: 3,
        authorLabel: "Synthetic Lonely Author",
        text: "Synthetic lonely review.",
        reviewedAt: new Date("2026-11-01T00:00:00Z"),
      },
    });
    await expect(createFillDraft(prisma, operatorB, lonely.id)).rejects.toMatchObject({
      status: 422,
      code: "template_not_configured",
    });
    await expect(prisma.replyDraft.count({ where: { reviewId: lonely.id } })).resolves.toBe(0);
  });

  it("denies cross-operator draft access and anonymous actors (X-SEC1)", async () => {
    const id = await reviewId("synthetic-003");
    const filled = await createFillDraft(prisma, operatorA, id);
    // operator-B cannot edit or fill on operator-A's data.
    await expect(
      saveReplyEdit(prisma, operatorB, filled.draft.id, 1, "Cross-operator edit."),
    ).rejects.toMatchObject({ status: 404 });
    await expect(createFillDraft(prisma, operatorB, id)).rejects.toMatchObject({ status: 404 });
    // Anonymous is denied everywhere.
    const anonymous: Actor = { kind: "anonymous" };
    await expect(
      saveReplyEdit(prisma, anonymous, filled.draft.id, 1, "Anon."),
    ).rejects.toMatchObject({
      status: 401,
    });
    await expect(createFillDraft(prisma, anonymous, id)).rejects.toMatchObject({ status: 401 });
  });

  it("a worker can fill but never saves operator edits", async () => {
    const id = await reviewId("synthetic-001");
    const filled = await createFillDraft(prisma, worker, id);
    await expect(
      saveReplyEdit(prisma, worker, filled.draft.id, 1, "Worker edit attempt."),
    ).rejects.toBeInstanceOf(AuthorizationError);
    try {
      await saveReplyEdit(prisma, worker, filled.draft.id, 1, "Worker edit attempt.");
    } catch (error) {
      expect((error as AuthorizationError).status).toBe(403);
    }
    await expect(prisma.replyDraft.count({ where: { reviewId: id } })).resolves.toBe(1);
  });

  it("rejects invalid edit text with the 422 envelope and no new version", async () => {
    const id = await reviewId("synthetic-007");
    const filled = await createFillDraft(prisma, operatorA, id);
    // Bounded text flows through zod → the 422 validation_failed envelope.
    await expect(saveReplyEdit(prisma, operatorA, filled.draft.id, 1, "")).rejects.toBeInstanceOf(
      z.ZodError,
    );
    await expect(
      saveReplyEdit(prisma, operatorA, filled.draft.id, 1, "x".repeat(4001)),
    ).rejects.toBeInstanceOf(z.ZodError);
    await expect(prisma.replyDraft.count({ where: { reviewId: id } })).resolves.toBe(1);
  });
});
