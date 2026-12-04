// erase-review script (prompt 39; G11; §S5 one-off, not an endpoint).
// Operator-approved erasure of ONE review's personal data: review text,
// author label and every reply version are replaced with the fixed
// placeholder, external references are nulled, and the row skeletons
// (IDs, versions, timestamps, marks) are kept — evidence is anonymised,
// never deleted (G11). The operational audit trail is the structured log
// line below (counts only; the audit table's closed action list gains no
// erasure action — see src/domain/privacy/purge.ts header); never logs
// or prints review/reply text (G12). Dry run by default; --apply writes.
import { PrismaPg } from "@prisma/adapter-pg";
import { z } from "zod";

import { REDACTED_PLACEHOLDER } from "../src/domain/privacy/purge";
import { PrismaClient } from "../src/generated/prisma/client";
import { createLogger } from "../src/lib/logger";

const argsSchema = z.object({
  seedReviewId: z.string().min(1).max(120),
  apply: z.boolean(),
});

export interface EraseOptions {
  seedReviewId: string;
  apply: boolean;
}

export interface EraseResult {
  reviewsAnonymised: number;
  repliesAnonymised: number;
  referencesNulled: number;
  dryRun: boolean;
}

/**
 * Anonymise one review's personal data. The review is located by its
 * stable seedReviewId within the single pilot business (G1).
 */
export async function eraseReview(
  prisma: PrismaClient,
  businessId: string,
  options: EraseOptions,
): Promise<EraseResult> {
  const review = await prisma.review.findFirst({
    where: { businessId, seedReviewId: options.seedReviewId },
    select: { id: true },
  });
  if (!review) {
    throw new Error("review not found");
  }

  if (!options.apply) {
    // Dry run: count what would change, write nothing.
    const [replies, references] = await Promise.all([
      prisma.replyDraft.count({ where: { reviewId: review.id } }),
      prisma.postedMark.count({
        where: { replyDraft: { reviewId: review.id }, externalReference: { not: null } },
      }),
    ]);
    return {
      reviewsAnonymised: 1,
      repliesAnonymised: replies,
      referencesNulled: references,
      dryRun: true,
    };
  }

  return prisma.$transaction(async (tx) => {
    // Anonymise the review row (skeleton kept: id, timestamps, status).
    await tx.review.update({
      where: { id: review.id },
      data: { text: REDACTED_PLACEHOLDER, authorLabel: REDACTED_PLACEHOLDER },
    });
    // Anonymise every reply version (skeletons kept).
    const replies = await tx.replyDraft.updateMany({
      where: { reviewId: review.id },
      data: { text: REDACTED_PLACEHOLDER },
    });
    // Null external references on this review's marks — the reviewed path
    // (G11): the append-only trigger is disabled for this transaction
    // only and re-enabled before the audit append; DDL rolls back with
    // the transaction on failure. Ordinary code can never do this.
    let referencesNulled = 0;
    const markCount = await tx.postedMark.count({
      where: { replyDraft: { reviewId: review.id }, externalReference: { not: null } },
    });
    if (markCount > 0) {
      await tx.$executeRaw`ALTER TABLE "posted_mark" DISABLE TRIGGER "posted_mark_no_update"`;
      try {
        const marks = await tx.postedMark.updateMany({
          where: { replyDraft: { reviewId: review.id }, externalReference: { not: null } },
          data: { externalReference: null },
        });
        referencesNulled = marks.count;
      } finally {
        await tx.$executeRaw`ALTER TABLE "posted_mark" ENABLE TRIGGER "posted_mark_no_update"`;
      }
    }
    // The operational audit trail is the structured log line in main()
    // (counts only) — no audit-table action is written here (see the
    // module header).
    return {
      reviewsAnonymised: 1,
      repliesAnonymised: replies.count,
      referencesNulled,
      dryRun: false,
    };
  });
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const apply = argv.includes("--apply");
  const seedReviewId = argv.find((a) => !a.startsWith("--"));
  const parsed = argsSchema.safeParse({ seedReviewId, apply });
  if (!parsed.success) {
    console.error("usage: erase-review <seedReviewId> [--apply]");
    process.exitCode = 2;
    return;
  }

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });
  try {
    const business = await prisma.business.findFirst({ select: { id: true } });
    if (!business) {
      console.error("erase-review: no business configured");
      process.exitCode = 1;
      return;
    }
    const result = await eraseReview(prisma, business.id, {
      seedReviewId: parsed.data.seedReviewId,
      apply: parsed.data.apply,
    });
    // Counts only — never review or reply text (G12, §S1).
    createLogger().info("review_erased", {
      seedReviewId: parsed.data.seedReviewId,
      apply: result.dryRun ? false : true,
      reviewsAnonymised: result.reviewsAnonymised,
      repliesAnonymised: result.repliesAnonymised,
      referencesNulled: result.referencesNulled,
    });
    console.log(
      `erase-review: ${result.dryRun ? "dry run — " : ""}reviews=${result.reviewsAnonymised} replies=${result.repliesAnonymised} references=${result.referencesNulled}`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown";
    console.error(`erase-review: failed — ${message}`);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (invokedDirectly) {
  void main();
}
