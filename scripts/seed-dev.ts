// Dev seed script — prompt 14. Loads the synthetic fixture and upserts
// reviews + templates idempotently (G4: same seedVersion is a no-op; a newer
// version updates content but never touches status, drafts or posted marks).
// The full F1 import (server action, validation errors, audit, UI states) is
// prompt 20; this script stays thin and dev-only. It prints counts only —
// never review or reply text (G12, 02-STANDARDS.md §S1).
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { PrismaPg } from "@prisma/adapter-pg";
import { z } from "zod";

import { PrismaClient } from "../src/generated/prisma/client";

// Fixture bounds follow SPEC-LOCK G5 and RD-01/G9.
export const fixtureSchema = z.object({
  label: z.literal("synthetic"),
  purpose: z.string().max(500).optional(),
  testOnly: z.boolean().optional(),
  seedVersion: z.number().int().min(1),
  business: z.object({ name: z.string().min(1).max(200) }),
  location: z.string().min(1).max(200),
  templates: z
    .array(
      z.object({
        rating: z.number().int().min(1).max(5),
        version: z.number().int().min(1),
        body: z.string().min(1).max(4000),
        variables: z.array(z.enum(["authorLabel", "businessName"])),
        approvedBy: z.string().min(1).max(120),
      }),
    )
    .max(25),
  reviews: z
    .array(
      z.object({
        seedReviewId: z.string().min(1).max(120),
        rating: z.number().int().min(1).max(5),
        authorLabel: z.string().min(1).max(200),
        text: z.string().min(1).max(4000),
        reviewedAt: z.iso.datetime({ offset: true }),
        status: z.enum(["received", "answered"]).optional(),
      }),
    )
    .max(500),
});

export type SeedFixture = z.infer<typeof fixtureSchema>;

export type SeedDeps = {
  now: () => Date;
  newId: () => string;
};

export const defaultSeedDeps: SeedDeps = {
  now: () => new Date(),
  newId: () => randomUUID(),
};

export type SeedResult = {
  businessId: string;
  created: number;
  updated: number;
  unchanged: number;
  templatesCreated: number;
};

export async function seedFromFixture(
  prisma: PrismaClient,
  fixture: unknown,
  deps: SeedDeps = defaultSeedDeps,
): Promise<SeedResult> {
  const parsed = fixtureSchema.parse(fixture);

  const business = await prisma.business.upsert({
    where: { name: parsed.business.name },
    create: { id: deps.newId(), name: parsed.business.name },
    update: {},
  });

  let created = 0;
  let updated = 0;
  let unchanged = 0;

  for (const review of parsed.reviews) {
    const existing = await prisma.review.findUnique({
      where: {
        businessId_seedReviewId: {
          businessId: business.id,
          seedReviewId: review.seedReviewId,
        },
      },
    });
    const content = {
      seedVersion: parsed.seedVersion,
      sourceLabel: parsed.label,
      locationLabel: parsed.location,
      rating: review.rating,
      authorLabel: review.authorLabel,
      text: review.text,
      reviewedAt: new Date(review.reviewedAt),
    };
    if (!existing) {
      await prisma.review.create({
        data: {
          id: deps.newId(),
          businessId: business.id,
          seedReviewId: review.seedReviewId,
          status: review.status ?? "received",
          ...content,
        },
      });
      created += 1;
    } else if (parsed.seedVersion <= existing.seedVersion) {
      // G4: same (or older) version is a no-op; lifecycle state is untouched.
      unchanged += 1;
    } else {
      // G4: newer version updates content only. Status, drafts and posted
      // evidence are preserved (X-ST3).
      await prisma.review.update({ where: { id: existing.id }, data: content });
      updated += 1;
    }
  }

  let templatesCreated = 0;
  for (const template of parsed.templates) {
    const existingTemplate = await prisma.replyTemplate.findUnique({
      where: {
        businessId_rating_version: {
          businessId: business.id,
          rating: template.rating,
          version: template.version,
        },
      },
    });
    if (!existingTemplate) {
      await prisma.replyTemplate.create({
        data: { id: deps.newId(), businessId: business.id, ...template },
      });
      templatesCreated += 1;
    }
  }

  return { businessId: business.id, created, updated, unchanged, templatesCreated };
}

async function main(): Promise<void> {
  const fixturePath =
    process.argv[2] ?? process.env.SEED_REVIEW_PATH ?? "fixtures/seed-reviews.synthetic.json";
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error("seed-dev: DATABASE_URL is not set. See .env.example.");
    process.exit(1);
  }
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: databaseUrl }),
  });
  try {
    const raw = readFileSync(path.resolve(fixturePath), "utf8");
    const result = await seedFromFixture(prisma, JSON.parse(raw));
    console.log(
      `seed-dev: created=${result.created} updated=${result.updated} unchanged=${result.unchanged} templatesCreated=${result.templatesCreated}`,
    );
  } catch (error) {
    const message =
      error instanceof z.ZodError
        ? error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")
        : String(error);
    console.error(`seed-dev: fixture rejected — ${message}`);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  void main();
}
