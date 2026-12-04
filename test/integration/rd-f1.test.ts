// RD-F1-P / RD-F1-F (prompt 20): the approved synthetic fixture loads one
// location's reviews once with the source label and stable IDs; an invalid
// fixture leaves the prior list unchanged; worker, anonymous and operator-B
// are denied; seed replay is idempotent; the audit row carries no review
// text. Synthetic data only — never real reviewer data (RD-02, G12).
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { Actor } from "@/domain/auth/can";
import { AuthorizationError } from "@/domain/auth/guard";
import { importSeed, SeedFixtureError } from "@/domain/seed/import";
import { listReviews } from "@/domain/seed/list";
import { PrismaClient } from "@/generated/prisma/client";

import { testClient, truncateAll } from "./helpers/db";

const FIXTURE_PATH = path.resolve("fixtures/seed-reviews.synthetic.json");

let prisma: PrismaClient;
let businessA: string;
let businessB: string;
let operatorA: Extract<Actor, { kind: "operator" }>;
let operatorB: Extract<Actor, { kind: "operator" }>;
let worker: Actor;
let anonymous: Actor;
let fixtureRaw: unknown;
let fixtureTexts: string[] = [];

function readFixture(): unknown {
  return JSON.parse(readFileSync(FIXTURE_PATH, "utf8")) as unknown;
}

beforeAll(() => {
  prisma = testClient();
  fixtureRaw = readFixture();
  const parsed = fixtureRaw as { reviews: Array<{ text: string }> };
  fixtureTexts = parsed.reviews.map((review) => review.text);
});

beforeEach(async () => {
  await truncateAll(prisma);
  const a = await prisma.business.create({
    data: { id: randomUUID(), name: "Synthetic F1 Business A" },
  });
  const b = await prisma.business.create({
    data: { id: randomUUID(), name: "Synthetic F1 Business B" },
  });
  businessA = a.id;
  businessB = b.id;
  operatorA = { kind: "operator", actorId: randomUUID(), businessId: businessA };
  operatorB = { kind: "operator", actorId: randomUUID(), businessId: businessB };
  worker = { kind: "worker", actorId: randomUUID(), businessId: businessA };
  anonymous = { kind: "anonymous" };
});

afterAll(async () => {
  await prisma.$disconnect();
});

const DEPS = { maxReviews: 500 };

describe("RD-F1-P", () => {
  it("loads the approved fixture once with source label and stable IDs", async () => {
    const result = await importSeed(prisma, operatorA, fixtureRaw, DEPS);
    expect(result.created).toBe(8);
    expect(result.unchanged).toBe(0);
    expect(result.templatesCreated).toBe(5);

    const items = await listReviews(prisma, operatorA);
    expect(items).toHaveLength(8);
    expect(items.every((item) => item.sourceLabel === "synthetic")).toBe(true);
    expect(items.every((item) => item.locationLabel === "Sample Location (synthetic)")).toBe(true);
    // Stable IDs: uuid values, and re-reading yields the same ids in the
    // same seedReviewId order (stable until F2 defines queue order).
    for (const item of items) {
      expect(item.id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
    }
    expect(items.map((item) => item.seedReviewId)).toEqual(
      [...items.map((item) => item.seedReviewId)].sort(),
    );
    const again = await listReviews(prisma, operatorA);
    expect(again.map((item) => item.id)).toEqual(items.map((item) => item.id));
    // Fixture status honoured: synthetic-007 is answered, the rest received.
    const answered = items.filter((item) => item.status === "answered");
    expect(answered).toHaveLength(1);
    expect(answered[0].seedReviewId).toBe("synthetic-007");
  });

  it("replays the same seed version with zero new rows (X-ST3)", async () => {
    await importSeed(prisma, operatorA, fixtureRaw, DEPS);
    const replay = await importSeed(prisma, operatorA, fixtureRaw, DEPS);
    expect(replay.created).toBe(0);
    expect(replay.updated).toBe(0);
    expect(replay.unchanged).toBe(8);
    await expect(prisma.review.count({ where: { businessId: businessA } })).resolves.toBe(8);
  });

  it("a newer seed version updates content but preserves operator state (G4)", async () => {
    await importSeed(prisma, operatorA, fixtureRaw, DEPS);
    // Move one review forward as the operator would (F2/F3 land later).
    const target = await prisma.review.findFirstOrThrow({
      where: { businessId: businessA, seedReviewId: "synthetic-001" },
    });
    await prisma.review.update({ where: { id: target.id }, data: { status: "answered" } });

    const nextVersion = JSON.parse(JSON.stringify(fixtureRaw)) as {
      seedVersion: number;
      reviews: Array<{ seedReviewId: string; text: string }>;
    };
    nextVersion.seedVersion = 2;
    nextVersion.reviews[0].text = "Synthetic revised text for version two.";

    const result = await importSeed(prisma, operatorA, nextVersion, DEPS);
    expect(result.created).toBe(0);
    expect(result.updated).toBe(8);

    const items = await listReviews(prisma, operatorA);
    const updated = items.find((item) => item.seedReviewId === "synthetic-001");
    expect(updated?.text).toBe("Synthetic revised text for version two.");
    // The operator's status survives the re-seed (evidence preserved).
    expect(updated?.status).toBe("answered");
    await expect(prisma.review.count({ where: { businessId: businessA } })).resolves.toBe(8);
  });

  it("writes one seed_import audit row without review text (X-AUD1)", async () => {
    await importSeed(prisma, operatorA, fixtureRaw, DEPS);
    const rows = await prisma.auditEntry.findMany({ where: { businessId: businessA } });
    expect(rows).toHaveLength(1);
    expect(rows[0].action).toBe("seed_import");
    expect(rows[0].outcome).toBe("success");
    expect(rows[0].actor).toBe(operatorA.actorId);
    const serialized = JSON.stringify(rows[0]);
    for (const text of fixtureTexts) {
      expect(serialized).not.toContain(text);
    }
  });
});

describe("RD-F1-F", () => {
  it("an invalid fixture leaves the prior list unchanged", async () => {
    await importSeed(prisma, operatorA, fixtureRaw, DEPS);
    const broken = JSON.parse(JSON.stringify(fixtureRaw)) as {
      reviews: Array<{ rating: number }>;
    };
    broken.reviews[0].rating = 9;

    await expect(importSeed(prisma, operatorA, broken, DEPS)).rejects.toBeInstanceOf(
      SeedFixtureError,
    );
    // Prior list untouched: same 8 rows, same content.
    const items = await listReviews(prisma, operatorA);
    expect(items).toHaveLength(8);
    expect(items[0].rating).toBeGreaterThanOrEqual(1);
    expect(items[0].rating).toBeLessThanOrEqual(5);
  });

  it("rejects malformed JSON shape before touching the database", async () => {
    await expect(
      importSeed(prisma, operatorA, { reviews: "not-an-array" }, DEPS),
    ).rejects.toBeInstanceOf(SeedFixtureError);
    await expect(prisma.review.count()).resolves.toBe(0);
  });

  it("denies worker and anonymous actors (X-SEC1)", async () => {
    await expect(importSeed(prisma, worker, fixtureRaw, DEPS)).rejects.toMatchObject({
      status: 403,
    });
    await expect(importSeed(prisma, anonymous, fixtureRaw, DEPS)).rejects.toMatchObject({
      status: 401,
    });
    await expect(prisma.review.count()).resolves.toBe(0);
  });

  it("scopes operator-B away from operator-A's reviews (X-SEC1)", async () => {
    await importSeed(prisma, operatorA, fixtureRaw, DEPS);
    // operator-B sees only their own (empty) list.
    await expect(listReviews(prisma, operatorB)).resolves.toHaveLength(0);
    // operator-B importing the same fixture writes under their own business.
    const resultB = await importSeed(prisma, operatorB, fixtureRaw, DEPS);
    expect(resultB.created).toBe(8);
    await expect(listReviews(prisma, operatorB)).resolves.toHaveLength(8);
    await expect(listReviews(prisma, operatorA)).resolves.toHaveLength(8);
    // A's rows were not touched by B's import.
    const aRows = await prisma.review.findMany({ where: { businessId: businessA } });
    expect(aRows).toHaveLength(8);
  });

  it("worker can read the list but not replace the seed", async () => {
    await importSeed(prisma, operatorA, fixtureRaw, DEPS);
    await expect(listReviews(prisma, worker)).resolves.toHaveLength(8);
    await expect(importSeed(prisma, worker, fixtureRaw, DEPS)).rejects.toBeInstanceOf(
      AuthorizationError,
    );
  });
});
