// Seed importer (prompt 20; F1; G3/G4/RD-02). Operator-only (the
// `replace_seed` capability), one transaction: all rows or none. Business
// scope comes from the session actor only, never from fixture input
// (02-STANDARDS.md §S1) — the fixture's business name is validated but the
// pilot is single-business, so imports always target the actor's business.
//
// G4 semantics: the same (or older) seedVersion is a no-op; a newer
// version refreshes seed-owned content and never touches status, drafts
// or posted evidence. Templates: an existing (business, rating, version)
// is a no-op; a newer approved version retires the previous approved row
// first, honouring the one-approved-per-rating partial unique index.
// The seed_import audit row is written inside the same transaction, so a
// failed import cannot leave an audit trail behind (and the closed
// AuditRow shape means no review text can ride along — G12).
import { appendAudit } from "@/domain/audit/append";
import type { Actor } from "@/domain/auth/can";
import { AuthorizationError, requireCapability } from "@/domain/auth/guard";
import type { PrismaClient } from "@/generated/prisma/client";
import { uuidIds } from "@/lib/ids";

import { parseSeedFixture } from "./parse";

/** Thrown when the fixture fails allow-list validation; carries only
 *  path+rule field errors (never received values). */
export class SeedFixtureError extends Error {
  readonly errors: string[];

  constructor(errors: string[]) {
    super("Seed fixture rejected");
    this.name = "SeedFixtureError";
    this.errors = errors;
  }
}

export interface ImportSeedDeps {
  /** Hard review-count cap (env SEED_REVIEW_COUNT, G5). */
  maxReviews: number;
  /** Injected ID source (prompt 16); defaults to the uuid generator. */
  newId?: () => string;
}

export interface ImportSeedResult {
  created: number;
  updated: number;
  unchanged: number;
  templatesCreated: number;
  templatesRetired: number;
}

export async function importSeed(
  db: PrismaClient,
  actor: Actor,
  raw: unknown,
  deps: ImportSeedDeps,
): Promise<ImportSeedResult> {
  const { actor: checked } = requireCapability(actor, "replace_seed");
  // Defensive: the capability matrix grants replace_seed to operators only.
  if (checked.kind !== "operator" || !checked.businessId) {
    throw new AuthorizationError(403, "Not allowed");
  }
  const businessId = checked.businessId;

  const parsed = parseSeedFixture(raw, { maxReviews: deps.maxReviews });
  if (!parsed.ok) throw new SeedFixtureError(parsed.errors);
  const fixture = parsed.fixture;
  const newId = deps.newId ?? uuidIds.newId;

  return db.$transaction(async (tx) => {
    let templatesCreated = 0;
    let templatesRetired = 0;
    for (const template of fixture.templates) {
      const sameVersion = await tx.replyTemplate.findUnique({
        where: {
          businessId_rating_version: {
            businessId,
            rating: template.rating,
            version: template.version,
          },
        },
      });
      if (sameVersion) continue; // idempotent: this version is already stored
      const approved = await tx.replyTemplate.findFirst({
        where: { businessId, rating: template.rating, status: "approved" },
      });
      if (approved && template.version < approved.version) continue; // never downgrade
      if (approved) {
        // Retire first so the one-approved-per-rating unique index holds.
        await tx.replyTemplate.update({
          where: { id: approved.id },
          data: { status: "retired" },
        });
        templatesRetired += 1;
      }
      await tx.replyTemplate.create({
        data: {
          id: newId(),
          businessId,
          rating: template.rating,
          version: template.version,
          body: template.body,
          variables: template.variables,
          approvedBy: template.approvedBy,
        },
      });
      templatesCreated += 1;
    }

    let created = 0;
    let updated = 0;
    let unchanged = 0;
    for (const review of fixture.reviews) {
      const existing = await tx.review.findUnique({
        where: { businessId_seedReviewId: { businessId, seedReviewId: review.seedReviewId } },
      });
      const content = {
        seedVersion: fixture.seedVersion,
        sourceLabel: fixture.label,
        locationLabel: fixture.location,
        rating: review.rating,
        authorLabel: review.authorLabel,
        text: review.text,
        reviewedAt: new Date(review.reviewedAt),
      };
      if (!existing) {
        await tx.review.create({
          data: {
            id: newId(),
            businessId,
            seedReviewId: review.seedReviewId,
            status: review.status ?? "received",
            ...content,
          },
        });
        created += 1;
      } else if (fixture.seedVersion > existing.seedVersion) {
        // G4: newer version refreshes seed-owned content only — status,
        // drafts and posted evidence are preserved (X-ST3).
        await tx.review.update({ where: { id: existing.id }, data: content });
        updated += 1;
      } else {
        unchanged += 1;
      }
    }

    await appendAudit(
      tx,
      {
        businessId,
        actor: checked.actorId,
        action: "seed_import",
        resource: "seed",
        outcome: "success",
      },
      { newId },
    );
    return { created, updated, unchanged, templatesCreated, templatesRetired };
  });
}
