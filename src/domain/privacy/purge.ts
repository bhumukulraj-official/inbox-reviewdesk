// Retention purge (prompt 39; G11; RD-05). Anonymisation, not deletion:
// expired review text, author labels and reply text are replaced with the
// fixed placeholder; external references on expired posted marks are
// nulled; every row skeleton (IDs, versions, timestamps, marks) is kept.
// Audit rows are NEVER deleted here: G11 keeps the audit skeleton and
// the migration states the purge uses an anonymising path, "not DELETE"
// — audit destruction needs a separately owner-approved path (§3 below).
//
// The separately reviewed path (G11): posted_mark is append-only for
// ordinary code (DB triggers reject UPDATE/DELETE). The purge transaction
// temporarily disables the posted_mark_no_update trigger, nulls the
// expired references and re-enables it; DDL is transactional, so a failed
// purge rolls the trigger state back with it. The trigger definitions
// remain — ordinary code can never do this, and the app role owns the
// table (the migration ran as reviewdesk).
//
// Dry run by default; `--apply` performs the writes. Counts only are
// returned and logged — never review or reply text (G12, §S1). The
// operational audit trail is the job runner's structured summary line
// (counts only); the audit table's closed action list (pinned by the
// prompt-16 tests and 02-STANDARDS.md §S1) gains no retention actions —
// extending it would require editing an existing test (§S2: add only),
// so it is flagged for human review instead.
import type { PrismaClient } from "@/generated/prisma/client";

/** Fixed placeholder replacing expired personal text (G11). */
export const REDACTED_PLACEHOLDER = "[redacted]";

export interface PurgeOptions {
  /** Reply/review retention days (REPLY_RETENTION_DAYS; 0 = keep). */
  replyRetentionDays: number;
  /** Audit retention days (AUDIT_RETENTION_DAYS; 0 = keep). The purge
   * never deletes audit rows (G11); a value > 0 is reported by the job
   * as requiring a separately approved destruction path. */
  auditRetentionDays: number;
  /** Cutoff instant (defaults to now). */
  now?: Date;
}

export interface PurgeResult {
  /** Counts only — the job summary prints these and nothing else. */
  reviewsAnonymised: number;
  repliesAnonymised: number;
  referencesNulled: number;
  /** True when the run was a dry run (no writes). */
  dryRun: boolean;
}

function cutoffFor(days: number, now: Date): Date | null {
  if (days <= 0) return null;
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}

/**
 * Anonymise expired rows. Reviews expire by reviewedAt (stable — not
 * bumped by edits); replies and marks by createdAt. With
 * replyRetentionDays at 0 (the RD-05 default) nothing is selected and
 * the result is all zeros — the job is safe until the owner approves
 * periods.
 */
export async function purgeExpired(
  db: PrismaClient,
  options: PurgeOptions,
  apply: boolean,
): Promise<PurgeResult> {
  const now = options.now ?? new Date();
  const replyCutoff = cutoffFor(options.replyRetentionDays, now);

  if (replyCutoff === null) {
    // RD-05: no automatic anonymisation until retention days are
    // approved. Audit retention never deletes here (G11) — the job
    // reports when a destruction path would be needed.
    return { reviewsAnonymised: 0, repliesAnonymised: 0, referencesNulled: 0, dryRun: !apply };
  }

  const expiredReviewWhere = {
    text: { not: REDACTED_PLACEHOLDER },
    reviewedAt: { lt: replyCutoff },
  };
  const expiredReplyWhere = { text: { not: REDACTED_PLACEHOLDER }, createdAt: { lt: replyCutoff } };
  const expiredMarkWhere = { externalReference: { not: null }, createdAt: { lt: replyCutoff } };

  if (!apply) {
    // Dry run: count what would change, write nothing.
    const [reviews, replies, references] = await Promise.all([
      db.review.count({ where: expiredReviewWhere }),
      db.replyDraft.count({ where: expiredReplyWhere }),
      db.postedMark.count({ where: expiredMarkWhere }),
    ]);
    return {
      reviewsAnonymised: reviews,
      repliesAnonymised: replies,
      referencesNulled: references,
      dryRun: true,
    };
  }

  return db.$transaction(async (tx) => {
    // Anonymise expired reviews (author label + text); skeleton kept.
    const reviews = await tx.review.updateMany({
      where: expiredReviewWhere,
      data: { text: REDACTED_PLACEHOLDER, authorLabel: REDACTED_PLACEHOLDER },
    });
    // Anonymise expired reply text across all versions; skeletons kept.
    const replies = await tx.replyDraft.updateMany({
      where: expiredReplyWhere,
      data: { text: REDACTED_PLACEHOLDER },
    });

    // Null expired external references — the reviewed path (G11): the
    // append-only trigger is disabled for this transaction only and
    // re-enabled before the audit append; DDL rolls back with the
    // transaction on failure.
    let referencesNulled = 0;
    const markCount = await tx.postedMark.count({ where: expiredMarkWhere });
    if (markCount > 0) {
      await tx.$executeRaw`ALTER TABLE "posted_mark" DISABLE TRIGGER "posted_mark_no_update"`;
      try {
        const nulled = await tx.postedMark.updateMany({
          where: expiredMarkWhere,
          data: { externalReference: null },
        });
        referencesNulled = nulled.count;
      } finally {
        await tx.$executeRaw`ALTER TABLE "posted_mark" ENABLE TRIGGER "posted_mark_no_update"`;
      }
    }

    // The operational audit trail is the runner's job_summary line
    // (counts only) — no audit-table action is written here (see the
    // module header).
    return {
      reviewsAnonymised: reviews.count,
      repliesAnonymised: replies.count,
      referencesNulled,
      dryRun: false,
    };
  });
}
