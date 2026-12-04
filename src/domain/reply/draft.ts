// Reply drafts (prompt 22; F3). createFillDraft: operator or worker
// (create_fill_draft); version 1 filled from the active template for the
// review's rating, recording template id and version; idempotent — a
// second fill returns the newest existing draft instead of duplicating.
// saveReplyEdit: operator only (save_reply_edit); the version guard
// returns 409 on a stale write; G6 blocks edits while the current
// version carries an active posted mark; RD-05 caps the version count;
// text is bounded and stored exactly as submitted. Every edit appends a
// reply_edit audit row inside the same transaction — the closed AuditRow
// shape means no reply text can ride along (G12). Template *edits* are
// never audited here because G7 provides no template-editing path at all.
import { appendAudit } from "@/domain/audit/append";
import { can, type Actor } from "@/domain/auth/can";
import { AuthorizationError, requireCapability } from "@/domain/auth/guard";
import { fillTemplate, TemplateFillError } from "@/domain/template/fill";
import type { PrismaClient, ReplyDraft } from "@/generated/prisma/client";
import { HttpError } from "@/lib/errors";
import { uuidIds } from "@/lib/ids";
import { replyTextSchema } from "@/lib/validation";

import { assertVersion, StaleVersionError } from "./assert-version";

export interface FillDraftDeps {
  newId?: () => string;
}

export interface FillDraftResult {
  draft: ReplyDraft;
  created: boolean;
}

export interface EditorState {
  review: {
    id: string;
    seedReviewId: string;
    rating: number;
    authorLabel: string;
    text: string;
    reviewedAt: Date;
    status: string;
    sourceLabel: string;
    locationLabel: string;
  };
  latestDraft: {
    id: string;
    version: number;
    text: string;
    editedBy: string;
    createdAt: Date;
  } | null;
  latestMarkStatus: "posted" | "unposted" | null;
  canFill: boolean;
  canSave: boolean;
}

// Scoped read for the reply editor: the review plus its newest draft and
// that draft's newest mark, in one query. Capability flags come from the
// matrix (can), never from request input.
export async function readReplyEditorState(
  db: PrismaClient,
  actor: Actor,
  reviewId: string,
): Promise<EditorState> {
  const { actor: checked } = requireCapability(actor, "read_reviews");
  const businessId = checked.businessId;
  if (!businessId) throw new AuthorizationError(403, "Not allowed");

  const review = await db.review.findFirst({
    where: { id: reviewId, businessId },
    include: {
      drafts: {
        orderBy: { version: "desc" },
        take: 1,
        include: {
          postedMarks: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1 },
        },
      },
    },
  });
  if (!review) throw new HttpError(404, "not_found", "Review not found");

  const latestDraft = review.drafts[0] ?? null;
  return {
    review: {
      id: review.id,
      seedReviewId: review.seedReviewId,
      rating: review.rating,
      authorLabel: review.authorLabel,
      text: review.text,
      reviewedAt: review.reviewedAt,
      status: review.status,
      sourceLabel: review.sourceLabel,
      locationLabel: review.locationLabel,
    },
    latestDraft: latestDraft
      ? {
          id: latestDraft.id,
          version: latestDraft.version,
          text: latestDraft.text,
          editedBy: latestDraft.editedBy,
          createdAt: latestDraft.createdAt,
        }
      : null,
    latestMarkStatus: latestDraft?.postedMarks[0]?.status ?? null,
    canFill: can(checked, "create_fill_draft"),
    canSave: can(checked, "save_reply_edit"),
  };
}

export async function createFillDraft(
  db: PrismaClient,
  actor: Actor,
  reviewId: string,
  deps: FillDraftDeps = {},
): Promise<FillDraftResult> {
  const { actor: checked } = requireCapability(actor, "create_fill_draft");
  if (checked.kind === "anonymous" || !checked.businessId) {
    throw new AuthorizationError(403, "Not allowed");
  }
  const businessId = checked.businessId;
  const newId = deps.newId ?? uuidIds.newId;

  return db.$transaction(async (tx) => {
    const review = await tx.review.findFirst({ where: { id: reviewId, businessId } });
    // Cross-scope and missing reviews are indistinguishable (X-SEC1).
    if (!review) throw new HttpError(404, "not_found", "Review not found");

    const existing = await tx.replyDraft.findFirst({
      where: { reviewId },
      orderBy: { version: "desc" },
    });
    if (existing) return { draft: existing, created: false };

    const template = await tx.replyTemplate.findFirst({
      where: { businessId, rating: review.rating, status: "approved" },
    });
    if (!template) {
      // Configuration blocker (RD-01): no draft, retryable error.
      throw new HttpError(
        422,
        "template_not_configured",
        "No approved template for this rating yet. Load the approved fixture first.",
      );
    }
    const business = await tx.business.findUnique({ where: { id: businessId } });
    if (!business) throw new HttpError(404, "not_found", "Review not found");

    let text: string;
    try {
      text = fillTemplate(
        {
          rating: template.rating,
          version: template.version,
          body: template.body,
          variables: template.variables,
        },
        { rating: review.rating, authorLabel: review.authorLabel },
        { name: business.name },
      );
    } catch (error) {
      if (error instanceof TemplateFillError) {
        throw new HttpError(422, error.code, `Template fill rejected: ${error.code}`);
      }
      throw error;
    }

    const draft = await tx.replyDraft.create({
      data: {
        id: newId(),
        businessId,
        reviewId,
        templateId: template.id,
        templateVersion: template.version,
        text,
        editedBy: checked.actorId,
        version: 1,
      },
    });
    return { draft, created: true };
  });
}

export interface SaveReplyEditDeps {
  /** RD-05 cap; defaults to the REPLY_VERSION_LIMIT env (default 10). */
  versionLimit?: number;
  newId?: () => string;
}

export async function saveReplyEdit(
  db: PrismaClient,
  actor: Actor,
  replyId: string,
  expectedVersion: number,
  text: string,
  deps: SaveReplyEditDeps = {},
): Promise<ReplyDraft> {
  const { actor: checked } = requireCapability(actor, "save_reply_edit");
  if (checked.kind !== "operator" || !checked.businessId) {
    throw new AuthorizationError(403, "Not allowed");
  }
  const businessId = checked.businessId;
  // Bounded, stored exactly as submitted — never trimmed or rewritten.
  const validatedText = replyTextSchema.parse(text);
  const versionLimit =
    deps.versionLimit ?? Number.parseInt(process.env.REPLY_VERSION_LIMIT ?? "10", 10);
  const newId = deps.newId ?? uuidIds.newId;

  return db.$transaction(async (tx) => {
    const draft = await tx.replyDraft.findFirst({ where: { id: replyId, businessId } });
    if (!draft) throw new HttpError(404, "not_found", "Reply not found");

    // The newest version of the review is the current state; editing an
    // older id, or a stale expectedVersion, is a 409 (S6).
    const latest = await tx.replyDraft.findFirst({
      where: { reviewId: draft.reviewId },
      orderBy: { version: "desc" },
    });
    if (!latest || latest.id !== draft.id) {
      throw new StaleVersionError(expectedVersion, latest?.version ?? draft.version);
    }
    assertVersion(expectedVersion, draft.version);

    // G6: an active posted mark on the current version blocks the edit
    // until the operator unposts (ADR-004 append-only evidence).
    const activeMark = await tx.postedMark.findFirst({
      where: { replyDraftId: draft.id },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    if (activeMark?.status === "posted") {
      throw new HttpError(
        409,
        "posted_lock",
        "This reply is marked as posted. Unpost it before editing.",
      );
    }

    const versionCount = await tx.replyDraft.count({ where: { reviewId: draft.reviewId } });
    if (versionCount >= versionLimit) {
      throw new HttpError(
        409,
        "version_limit_reached",
        `Reply versions are capped at ${versionLimit}.`,
      );
    }

    const next = await tx.replyDraft.create({
      data: {
        id: newId(),
        businessId,
        reviewId: draft.reviewId,
        templateId: draft.templateId,
        templateVersion: draft.templateVersion,
        text: validatedText,
        editedBy: checked.actorId,
        version: draft.version + 1,
      },
    });
    await appendAudit(
      tx,
      {
        businessId,
        actor: checked.actorId,
        action: "reply_edit",
        resource: "reply_draft",
        outcome: "success",
      },
      { newId },
    );
    return next;
  });
}
