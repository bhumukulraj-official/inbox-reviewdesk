// Posted marks (prompt 23; F4; RD-04, ADR-004, G6). Append-only evidence
// of an operator-confirmed external action: the app never posts, never
// calls Google and never claims publication. markPosted inserts one
// `posted` row behind a version guard (409 stale → prior mark unchanged,
// §S6); unpost inserts a new `unposted` row and never touches the posted
// one. Denied attempts are audited (`denied`) before the error is
// rethrown; those rows are best-effort so an audit failure can never mask
// the real outcome. Audit rows carry actor/action/resource/outcome only —
// the closed AuditRow shape means reference or reason text cannot ride
// along (G12).
import { appendAudit } from "@/domain/audit/append";
import { can, type Actor } from "@/domain/auth/can";
import { AuthorizationError, requireCapability } from "@/domain/auth/guard";
import { assertVersion } from "@/domain/reply/assert-version";
import type { Prisma, PrismaClient, PostedMark } from "@/generated/prisma/client";
import { HttpError } from "@/lib/errors";
import { uuidIds } from "@/lib/ids";

import { parseMarkPosted, parseUnpost, PostedValidationError } from "./rules";

export interface PostedMarkDeps {
  newId?: () => string;
  now?: () => Date;
}

export interface PostedState {
  reviewId: string;
  latestDraftId: string | null;
  latestDraftVersion: number | null;
  latestMarkId: string | null;
  latestMarkStatus: "posted" | "unposted" | null;
  history: PostedHistoryRow[];
  canMark: boolean;
  canUnpost: boolean;
}

export interface PostedHistoryRow {
  id: string;
  status: "posted" | "unposted";
  externalReference: string | null;
  postedAt: Date;
  reason: string | null;
  actor: string;
  createdAt: Date;
}

function markInclude(): {
  orderBy: Array<{ createdAt: "desc" } | { id: "desc" }>;
  take: number;
} {
  return {
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 3,
  };
}

async function loadScopedDraft(
  db: Prisma.TransactionClient,
  businessId: string,
  draftId: string,
): Promise<Prisma.ReplyDraftGetPayload<{ include: { postedMarks: true } }> | null> {
  return db.replyDraft.findFirst({
    where: { id: draftId, businessId },
    include: { postedMarks: markInclude() },
  });
}

export async function readPostedState(
  db: PrismaClient,
  actor: Actor,
  reviewId: string,
): Promise<PostedState> {
  const { actor: checked } = requireCapability(actor, "read_reviews");
  const businessId = checked.businessId;
  if (!businessId) throw new AuthorizationError(403, "Not allowed");

  const review = await db.review.findFirst({
    where: { id: reviewId, businessId },
    include: {
      drafts: {
        orderBy: { version: "desc" },
        take: 1,
        include: { postedMarks: markInclude() },
      },
    },
  });
  // Cross-scope and missing are indistinguishable (X-SEC1).
  if (!review) throw new HttpError(404, "not_found", "Review not found");

  const latestDraft = review.drafts[0] ?? null;
  return {
    reviewId,
    latestDraftId: latestDraft?.id ?? null,
    latestDraftVersion: latestDraft?.version ?? null,
    latestMarkId: latestDraft?.postedMarks[0]?.id ?? null,
    latestMarkStatus: latestDraft?.postedMarks[0]?.status ?? null,
    history: (latestDraft?.postedMarks ?? []).map(toHistoryRow),
    canMark: can(checked, "mark_posted", "posted_mark"),
    canUnpost: can(checked, "unpost", "posted_mark"),
  };
}

export async function readPostedHistory(
  db: PrismaClient,
  actor: Actor,
  reviewId: string,
): Promise<PostedHistoryRow[]> {
  const state = await readPostedState(db, actor, reviewId);
  // Oldest first: the evidence trail reads chronologically.
  return [...state.history].reverse();
}

export async function markPosted(
  db: PrismaClient,
  actor: Actor,
  replyId: string,
  expectedVersion: number,
  input: { confirmed: unknown; externalReference?: string | null; postedAt?: Date | string | null },
  deps: PostedMarkDeps = {},
): Promise<PostedMark> {
  const newId = deps.newId ?? uuidIds.newId;
  const now = deps.now ?? (() => new Date());

  // Resolve the scoped actor first (never audited when denied: the row
  // ledger is per business and the actor may not belong to one).
  const { businessId, actorId } = await resolveMarkActor(db, actor, "mark_posted");

  // Validate before touching data: confirmation, reference and date.
  let validated;
  try {
    validated = parseMarkPosted(input, now());
  } catch (error) {
    if (error instanceof PostedValidationError) {
      await auditDenial(db, businessId, actorId, error.code);
      throw new HttpError(422, error.code, error.message);
    }
    throw error;
  }

  try {
    return await db.$transaction(async (tx) => {
      const draft = await loadScopedDraft(tx, businessId, replyId);
      if (!draft) throw new HttpError(404, "not_found", "Reply not found");

      // Stale reply: the newest version is the current state (§S6).
      const latest = await tx.replyDraft.findFirst({
        where: { reviewId: draft.reviewId },
        orderBy: { version: "desc" },
      });
      if (!latest || latest.id !== draft.id) {
        throw new HttpError(
          409,
          "stale_version",
          "This reply changed since it loaded. Reload and try again.",
        );
      }
      assertVersion(expectedVersion, draft.version);

      // Illegal transition: a review with no saved reply cannot be posted.
      const savedReply = await tx.replyDraft.count({ where: { reviewId: draft.reviewId } });
      if (savedReply === 0) {
        throw new HttpError(422, "no_saved_reply", "Save a reply draft before marking it posted.");
      }

      // Already posted: the latest mark is `posted` — 409, prior row untouched.
      const activeMark = draft.postedMarks[0];
      if (activeMark?.status === "posted") {
        throw new HttpError(409, "already_posted", "This reply is already marked as posted.");
      }

      const mark = await tx.postedMark.create({
        data: {
          id: newId(),
          businessId,
          replyDraftId: draft.id,
          status: "posted",
          externalReference: validated.externalReference,
          postedAt: validated.postedAt,
          actor: actorId,
          createdAt: now(),
        },
      });
      await appendAudit(
        tx,
        {
          businessId,
          actor: actorId,
          action: "posted",
          resource: "posted_mark",
          outcome: "success",
        },
        { newId },
      );
      return mark;
    });
  } catch (error) {
    await auditDenial(db, businessId, actorId, httpCode(error));
    throw error;
  }
}

export async function unpost(
  db: PrismaClient,
  actor: Actor,
  replyId: string,
  expectedVersion: number,
  expectedMarkId: string,
  reason: string,
  deps: PostedMarkDeps = {},
): Promise<PostedMark> {
  const newId = deps.newId ?? uuidIds.newId;
  const now = deps.now ?? (() => new Date());

  const { businessId, actorId } = await resolveMarkActor(db, actor, "unpost");

  let validated;
  try {
    validated = parseUnpost(reason);
  } catch (error) {
    if (error instanceof PostedValidationError) {
      await auditDenial(db, businessId, actorId, error.code);
      throw new HttpError(422, error.code, error.message);
    }
    throw error;
  }

  try {
    return await db.$transaction(async (tx) => {
      const draft = await loadScopedDraft(tx, businessId, replyId);
      if (!draft) throw new HttpError(404, "not_found", "Reply not found");

      const latest = await tx.replyDraft.findFirst({
        where: { reviewId: draft.reviewId },
        orderBy: { version: "desc" },
      });
      if (!latest || latest.id !== draft.id) {
        throw new HttpError(
          409,
          "stale_version",
          "This reply changed since it loaded. Reload and try again.",
        );
      }
      assertVersion(expectedVersion, draft.version);

      // Reversal targets the exact posted row the operator saw; a changed
      // or missing one is stale (409) — append-only, nothing edited.
      const target = await tx.postedMark.findFirst({
        where: { id: expectedMarkId, replyDraftId: draft.id },
      });
      if (!target) {
        throw new HttpError(409, "not_posted", "This reply is not marked as posted.");
      }
      const activeMark = draft.postedMarks[0];
      if (activeMark?.status !== "posted" || activeMark.id !== target.id) {
        throw new HttpError(409, "not_posted", "This reply is not marked as posted.");
      }

      const mark = await tx.postedMark.create({
        data: {
          id: newId(),
          businessId,
          replyDraftId: draft.id,
          status: "unposted",
          reason: validated.reason,
          postedAt: now(),
          actor: actorId,
          createdAt: now(),
        },
      });
      await appendAudit(
        tx,
        {
          businessId,
          actor: actorId,
          action: "unposted",
          resource: "posted_mark",
          outcome: "success",
        },
        { newId },
      );
      return mark;
    });
  } catch (error) {
    await auditDenial(db, businessId, actorId, httpCode(error));
    throw error;
  }
}

function toHistoryRow(mark: Prisma.PostedMarkGetPayload<{ include: never }>): PostedHistoryRow {
  return {
    id: mark.id,
    status: mark.status,
    externalReference: mark.externalReference,
    postedAt: mark.postedAt,
    reason: mark.reason,
    actor: mark.actor,
    createdAt: mark.createdAt,
  };
}

// Capability check plus operator/business resolution for the mark
// actions. Denials are never audited here: an anonymous or cross-operator
// actor has no business ledger row of their own, and writing a denial
// against a guessed business would be worse than not recording it. The
// audited denials are the in-scope ones (stale, already posted, missing
// reason/reference) recorded by the callers below.
async function resolveMarkActor(
  db: PrismaClient,
  actor: Actor,
  action: "mark_posted" | "unpost",
): Promise<{ actor: Actor; businessId: string; actorId: string }> {
  const { actor: checked } = requireCapability(actor, action, "posted_mark");
  if (checked.kind !== "operator" || !checked.businessId) {
    throw new AuthorizationError(403, "Not allowed");
  }
  // The business must still exist (deleted between session and write).
  const business = await db.business.findUnique({ where: { id: checked.businessId } });
  if (!business) throw new AuthorizationError(403, "Not allowed");
  return { actor: checked, businessId: checked.businessId, actorId: checked.actorId };
}

function httpCode(error: unknown): string | null {
  if (typeof error === "object" && error !== null && "code" in error) {
    return String((error as { code: unknown }).code);
  }
  return null;
}

// Denied attempts are audited best-effort (§S1: denied attempts are
// audited): only in-scope failures — the caller resolved a real business
// and the error is a known one (409/422). Best-effort means an audit
// failure never masks the original error.
async function auditDenial(
  db: PrismaClient,
  businessId: string,
  actorId: string,
  code: string | null,
): Promise<void> {
  if (
    code === null ||
    ![
      "stale_version",
      "already_posted",
      "not_posted",
      "no_saved_reply",
      "confirmation_required",
      "invalid_reference",
      "invalid_posted_at",
      "reason_required",
    ].includes(code)
  ) {
    return;
  }
  try {
    await appendAudit(db, {
      businessId,
      actor: actorId,
      action: "denied",
      resource: "posted_mark",
      outcome: "denied",
    });
  } catch {
    // Best-effort: never mask the original error.
  }
}
