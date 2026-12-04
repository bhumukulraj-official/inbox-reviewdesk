// Breach-readiness query tests — prompt 39 (§S1: audit answers what,
// when, how many, which data — with no review text). Synthetic data only.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { breachSummary } from "@/domain/privacy/breach";
import { importSeed } from "@/domain/seed/import";
import type { Actor } from "@/domain/auth/can";
import { PrismaClient } from "@/generated/prisma/client";

import { testClient, truncateAll } from "./helpers/db";

let prisma: PrismaClient;
let businessA: string;
let operator: Extract<Actor, { kind: "operator" }>;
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
    data: { id: randomUUID(), name: "Synthetic Breach Business" },
  });
  businessA = a.id;
  operator = { kind: "operator", actorId: randomUUID(), businessId: businessA };
  await importSeed(prisma, operator, fixtureRaw, { maxReviews: 500 });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("breachSummary (§S1)", () => {
  it("answers what, when, how many and which fields — with no review text", async () => {
    const secret = await prisma.review.findFirstOrThrow({ where: { businessId: businessA } });
    const summary = await breachSummary(prisma, businessA);

    // What happened: the seed import is audited.
    const actions = summary.actions.map((a) => `${a.action}:${a.outcome}`);
    expect(actions).toContain("seed_import:success");
    // When: last-seen timestamps are ISO strings.
    const lastSeen = summary.lastSeen["seed_import:success"];
    expect(lastSeen).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    // How many: the fixture's review count.
    expect(summary.reviewCount).toBe(fixtureRaw.reviews.length);
    // Which data fields: the review table's personal columns.
    expect(summary.reviewFields).toContain("authorLabel");
    expect(summary.reviewFields).toContain("text");
    // No review text anywhere in the summary (G12, §S1).
    expect(JSON.stringify(summary)).not.toContain(secret.text);
    expect(JSON.stringify(summary)).not.toContain(secret.authorLabel);
  });

  it("is scoped to the business (operator-B sees nothing of operator-A)", async () => {
    const other = await prisma.business.create({
      data: { id: randomUUID(), name: "Synthetic Breach Business B" },
    });
    const summary = await breachSummary(prisma, other.id);
    expect(summary.reviewCount).toBe(0);
    expect(summary.actions).toHaveLength(0);
  });
});
