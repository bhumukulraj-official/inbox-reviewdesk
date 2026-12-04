// Integration gap tests for the seed module (prompt 51; RD-F1-P/F, X-ST3,
// X-SEC1). The F1 suite proves load, replay, newer-version content
// refresh and invalid-fixture atomicity; these tests cover the branches
// the coverage report flagged: template version retire and downgrade
// rules, the concurrent-import race path in upsertSeedReview, the
// non-unique-violation rethrow, and the fail-closed business-scope
// guards. Real PostgreSQL, truncated per test; synthetic data only.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { Actor } from "@/domain/auth/can";
import { AuthorizationError } from "@/domain/auth/guard";
import { readQueue } from "@/domain/ordering/queue";
import { importSeed } from "@/domain/seed/import";
import { listReviews } from "@/domain/seed/list";
import { upsertSeedReview } from "@/domain/seed/upsert";
import { PrismaClient } from "@/generated/prisma/client";

import { testClient, truncateAll } from "./helpers/db";

const FIXTURE_PATH = path.resolve("fixtures/seed-reviews.synthetic.json");
const FIXED_NOW = new Date("2026-11-01T09:00:00Z");
const IMPORT_DEPS = { maxReviews: 500 };

let prisma: PrismaClient;
let businessA: string;
let operatorA: Extract<Actor, { kind: "operator" }>;
let fixtureRaw: Record<string, unknown>;

function fixtureWithTemplates(version: number, seedVersion: number): Record<string, unknown> {
  const copy = structuredClone(fixtureRaw) as {
    seedVersion: number;
    templates: Array<Record<string, unknown>>;
  };
  copy.seedVersion = seedVersion;
  copy.templates = copy.templates.map((template) => ({ ...template, version }));
  return copy as unknown as Record<string, unknown>;
}

beforeAll(() => {
  prisma = testClient();
  fixtureRaw = JSON.parse(readFileSync(FIXTURE_PATH, "utf8")) as Record<string, unknown>;
});

beforeEach(async () => {
  await truncateAll(prisma);
  const business = await prisma.business.create({
    data: { id: randomUUID(), name: "Synthetic Seed-Gaps Business" },
  });
  businessA = business.id;
  operatorA = { kind: "operator", actorId: randomUUID(), businessId: businessA };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("seed template versioning (RD-F1-P)", () => {
  it("retires the previous approved version when a newer one arrives", async () => {
    const first = await importSeed(prisma, operatorA, fixtureRaw, IMPORT_DEPS);
    expect(first.templatesCreated).toBe(5);
    expect(first.templatesRetired).toBe(0);

    const second = await importSeed(
      prisma,
      operatorA,
      fixtureWithTemplates(2, (fixtureRaw.seedVersion as number) + 1),
      IMPORT_DEPS,
    );
    expect(second.templatesCreated).toBe(5);
    expect(second.templatesRetired).toBe(5);

    // Exactly one approved template per rating, and the old version is
    // retired — never deleted (the evidence trail survives).
    for (const rating of [1, 2, 3, 4, 5]) {
      const approved = await prisma.replyTemplate.count({
        where: { businessId: businessA, rating, status: "approved" },
      });
      const retired = await prisma.replyTemplate.count({
        where: { businessId: businessA, rating, status: "retired" },
      });
      expect(approved).toBe(1);
      expect(retired).toBe(1);
    }
  });

  it("never replaces an approved template with an older, unstored version", async () => {
    const ratingFive = (fixtureRaw.templates as Array<Record<string, unknown>>).find(
      (template) => template.rating === 5,
    ) as Record<string, unknown>;
    const onlyV2 = {
      ...structuredClone(fixtureRaw),
      seedVersion: 1,
      templates: [{ ...ratingFive, version: 2 }],
      reviews: [],
    };
    const first = await importSeed(prisma, operatorA, onlyV2, IMPORT_DEPS);
    expect(first.templatesCreated).toBe(1);

    // A fixture carrying version 1 for the same rating: version 1 was
    // never stored, but it is older than the approved version 2 — the
    // downgrade rule must skip it entirely.
    const downgrade = {
      ...structuredClone(fixtureRaw),
      seedVersion: 2,
      templates: [{ ...ratingFive, version: 1 }],
      reviews: [],
    };
    const second = await importSeed(prisma, operatorA, downgrade, IMPORT_DEPS);
    expect(second.templatesCreated).toBe(0);
    expect(second.templatesRetired).toBe(0);

    const v1 = await prisma.replyTemplate.count({
      where: { businessId: businessA, rating: 5, version: 1 },
    });
    expect(v1).toBe(0);
    const approved = await prisma.replyTemplate.findFirstOrThrow({
      where: { businessId: businessA, rating: 5, status: "approved" },
    });
    expect(approved.version).toBe(2);
  });
});

describe("concurrent seed upserts (RD-F1-P/F, X-ST3)", () => {
  const raceData = {
    businessId: "",
    seedReviewId: "race-001",
    seedVersion: 1,
    sourceLabel: "synthetic",
    locationLabel: "Synthetic Race Location",
    rating: 4,
    authorLabel: "Synthetic Race Author",
    text: "Synthetic race review text.",
    reviewedAt: FIXED_NOW,
  };

  it("creates exactly one row and both callers agree on the winner", async () => {
    const data = { ...raceData, businessId: businessA };
    const [a, b] = await Promise.all([
      upsertSeedReview(prisma, data),
      upsertSeedReview(prisma, data),
    ]);
    const rows = await prisma.review.count({
      where: { businessId: businessA, seedReviewId: "race-001" },
    });
    expect(rows).toBe(1);
    // Whichever path each caller took (create, existing-hit or the
    // lost-race recovery), the stored row is the single source of truth.
    expect(a.review.id).toBe(b.review.id);
    expect(a.review.seedVersion).toBe(1);
    expect(b.review.seedVersion).toBe(1);
  });

  it("propagates a non-unique database error and writes nothing (RD-F1-F)", async () => {
    // authorLabel is VarChar(200): the database rejects the oversize
    // value with a data error (not P2002), which must propagate —
    // swallowed errors would hide corruption.
    const data = { ...raceData, businessId: businessA, authorLabel: "x".repeat(201) };
    await expect(upsertSeedReview(prisma, data)).rejects.toBeTruthy();
    const rows = await prisma.review.count({
      where: { businessId: businessA, seedReviewId: "race-001" },
    });
    expect(rows).toBe(0);
  });
});

describe("fail-closed business scope (X-SEC1)", () => {
  it("denies an operator actor that carries no business scope at every seed entry point", async () => {
    const noScope: Actor = { kind: "operator", actorId: randomUUID(), businessId: "" };
    await expect(importSeed(prisma, noScope, fixtureRaw, IMPORT_DEPS)).rejects.toMatchObject({
      status: 403,
    });
    await expect(listReviews(prisma, noScope)).rejects.toBeInstanceOf(AuthorizationError);
    await expect(readQueue(prisma, noScope, "unanswered")).rejects.toBeInstanceOf(
      AuthorizationError,
    );
    // Nothing was written by any denied call.
    expect(await prisma.review.count()).toBe(0);
    expect(await prisma.replyTemplate.count()).toBe(0);
  });
});
