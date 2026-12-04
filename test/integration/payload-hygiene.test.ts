// Payload hygiene (prompt 53; X-SEC1/X-SEC3, 02-STANDARDS.md §S1 and §S3,
// ARCHITECTURE §Security and privacy model, DATA-INVENTORY minimality):
// response payloads carry the actor's own data and nothing internal —
// no password material, no session stamps, no connection strings or
// secret values, and no ids or texts belonging to another business.
// The scoped user, the queue/list rows, the posted history and the audit
// trail are each serialized and swept. Synthetic data only; real
// database; no production code changed.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { AuthOptions } from "next-auth";

import type { Actor } from "@/domain/auth/can";
import { LoginRateLimiter } from "@/domain/auth/rate-limit";
import { createAuthOptions } from "@/domain/auth/options";
import { markPosted, readPostedHistory, unpost } from "@/domain/posted/marks";
import { createFillDraft, saveReplyEdit } from "@/domain/reply/draft";
import { readQueue } from "@/domain/ordering/queue";
import { importSeed } from "@/domain/seed/import";
import { listReviews } from "@/domain/seed/list";
import { PrismaClient } from "@/generated/prisma/client";

import { provisionOperator } from "../../scripts/provision-operator";
import { testClient, truncateAll } from "./helpers/db";

const FIXTURE_PATH = path.resolve("fixtures/seed-reviews.synthetic.json");
const EMAIL = "operator@synthetic.test";
const PASSWORD = "synthetic-hygiene-password";
const SAVED_TEXT = "Synthetic hygiene saved reply — never in a payload sweep.";
const SEED_DEPS = { maxReviews: 500 };

type AuthorizeFn = (
  credentials: Record<string, string> | undefined,
  req?: { headers?: Record<string, string> },
) => Promise<{ id: string; email: string; businessId: string } | null>;

function authorizeFrom(options: AuthOptions): AuthorizeFn {
  // Same wiring read as login-authorize.test.ts: v4 keeps the configured
  // authorize under the nested provider options.
  const raw = options.providers?.[0] as unknown as
    { options?: { authorize?: AuthorizeFn }; authorize?: AuthorizeFn } | undefined;
  const authorize = raw?.options?.authorize ?? raw?.authorize;
  if (!authorize) throw new Error("credentials provider not wired");
  return authorize;
}

let prisma: PrismaClient;
let businessA: string;
let businessB: string;
let operatorA: Extract<Actor, { kind: "operator" }>;
let fixtureRaw: unknown;
let textSentinels: string[] = [];
// Secret sentinels: values that must never ride along in any payload.
// Only swept when defined in this environment (no invented failures).
let secretSentinels: string[] = [];

function collectSecretSentinels(): void {
  const candidates = [
    process.env.SESSION_SECRET,
    process.env.DATABASE_URL,
    process.env.DATABASE_URL_TEST,
  ];
  secretSentinels = candidates.filter(
    (value): value is string => typeof value === "string" && value.length >= 8,
  );
}

beforeAll(() => {
  prisma = testClient();
  fixtureRaw = JSON.parse(readFileSync(FIXTURE_PATH, "utf8")) as unknown;
  const parsed = fixtureRaw as { reviews: Array<{ text: string; authorLabel: string }> };
  textSentinels = [
    ...new Set(parsed.reviews.flatMap((review) => [review.text, review.authorLabel])),
  ].filter((value) => value.length >= 8);
  collectSecretSentinels();
});

let reviewA1: string;
let draftA1: string;
let draftAVersion: number;

beforeEach(async () => {
  await truncateAll(prisma);
  const a = await prisma.business.create({
    data: { id: randomUUID(), name: "Synthetic Hygiene Business A" },
  });
  const b = await prisma.business.create({
    data: { id: randomUUID(), name: "Synthetic Hygiene Business B" },
  });
  businessA = a.id;
  businessB = b.id;
  operatorA = { kind: "operator", actorId: randomUUID(), businessId: businessA };
  await importSeed(prisma, operatorA, fixtureRaw, SEED_DEPS);
  await importSeed(
    prisma,
    { kind: "operator", actorId: randomUUID(), businessId: businessB },
    fixtureRaw,
    SEED_DEPS,
  );
  const review = await prisma.review.findFirstOrThrow({
    where: { businessId: businessA, seedReviewId: "synthetic-001" },
  });
  reviewA1 = review.id;
  const filled = await createFillDraft(prisma, operatorA, reviewA1);
  await saveReplyEdit(prisma, operatorA, filled.draft.id, 1, SAVED_TEXT);
  const latest = await prisma.replyDraft.findFirstOrThrow({
    where: { reviewId: reviewA1 },
    orderBy: { version: "desc" },
  });
  draftA1 = latest.id;
  draftAVersion = latest.version;
});

afterAll(async () => {
  await prisma.$disconnect();
});

/** Every internal-field marker the sweep checks, doc-derived:
 * password material (§S1 Argon2id), the session stamp (session-stamp.ts
 * is server-side only), config secrets (§S1), and stack traces (§S1). */
function expectPayloadClean(serialized: string, extraForbidden: readonly string[] = []): void {
  expect(serialized).not.toContain("$argon2");
  expect(serialized).not.toContain("passwordHash");
  expect(serialized).not.toContain("sessionVersion");
  expect(serialized).not.toContain(PASSWORD);
  for (const secret of secretSentinels) {
    expect(serialized).not.toContain(secret);
  }
  expect(serialized).not.toMatch(/\n\s+at\s|\bError:|\.ts:\d+/);
  for (const forbidden of extraForbidden) {
    expect(serialized).not.toContain(forbidden);
  }
}

describe("payload hygiene (X-SEC1, X-SEC3, §S1, §S3)", () => {
  it("the scoped user from authorize carries identity and scope only — no password material or secrets (X-SEC3)", async () => {
    await provisionOperator({
      prisma,
      email: EMAIL,
      businessName: "Synthetic Hygiene Business A",
      password: PASSWORD,
      newId: () => randomUUID(),
      now: () => new Date("2026-11-01T09:00:00Z"),
    });
    const limiter = new LoginRateLimiter({ maxAttempts: 3, windowMs: 60_000, now: () => 0 });
    const authorize = authorizeFrom(createAuthOptions({ getDb: () => prisma, limiter }));
    const user = await authorize(
      { email: EMAIL, password: PASSWORD },
      { headers: { "x-forwarded-for": "203.0.113.20" } },
    );
    expect(user).not.toBeNull();
    expect(user?.email).toBe(EMAIL);
    expect(user?.businessId).toBe(businessA);
    expectPayloadClean(JSON.stringify(user));
  });

  it("queue and list payloads carry no internal fields and no other business's ids (§S1, X-SEC1)", async () => {
    const queueA = await readQueue(prisma, operatorA, "all");
    const listA = await listReviews(prisma, operatorA);
    const operatorB: Extract<Actor, { kind: "operator" }> = {
      kind: "operator",
      actorId: randomUUID(),
      businessId: businessB,
    };
    const queueB = await readQueue(prisma, operatorB, "all");
    const listB = await listReviews(prisma, operatorB);

    for (const payload of [queueA, listA]) {
      const serialized = JSON.stringify(payload);
      expectPayloadClean(serialized);
      expect(serialized).not.toContain(businessB);
    }
    for (const payload of [queueB, listB]) {
      const serialized = JSON.stringify(payload);
      expectPayloadClean(serialized);
      expect(serialized).not.toContain(businessA);
      expect(serialized).not.toContain(reviewA1);
      expect(serialized).not.toContain(draftA1);
    }
  });

  it("the posted history payload carries no review or reply text and no secrets (§S3 minimality)", async () => {
    const posted = await markPosted(prisma, operatorA, draftA1, draftAVersion, {
      confirmed: true,
      externalReference: "Synthetic hygiene reference",
    });
    await unpost(prisma, operatorA, draftA1, draftAVersion, posted.id, "Synthetic hygiene reason");
    const history = await readPostedHistory(prisma, operatorA, reviewA1);
    expect(history).toHaveLength(2);
    const serialized = JSON.stringify(history);
    expectPayloadClean(serialized);
    for (const sentinel of textSentinels) {
      expect(serialized).not.toContain(sentinel);
    }
    expect(serialized).not.toContain(SAVED_TEXT);
  });

  it("audit rows after a full journey carry no review/reply text, hashes or secrets (X-AUD1, §S3)", async () => {
    // Journey: seed import (beforeEach), fill, edit, posted, unpost, and
    // one denied attempt (worker saving an edit).
    const worker: Actor = { kind: "worker", actorId: randomUUID(), businessId: businessA };
    await expect(
      saveReplyEdit(prisma, worker, draftA1, draftAVersion, "Synthetic denied attempt."),
    ).rejects.toMatchObject({ status: 403 });
    const posted = await markPosted(prisma, operatorA, draftA1, draftAVersion, {
      confirmed: true,
    });
    await unpost(prisma, operatorA, draftA1, draftAVersion, posted.id, "Synthetic hygiene reason");

    const rows = await prisma.auditEntry.findMany({ where: { businessId: businessA } });
    expect(rows.length).toBeGreaterThan(0); // the journey audited, not vacuously clean
    for (const row of rows) {
      const serialized = JSON.stringify(row);
      expectPayloadClean(serialized);
      for (const sentinel of textSentinels) {
        expect(serialized).not.toContain(sentinel);
      }
      expect(serialized).not.toContain(SAVED_TEXT);
      expect(serialized).not.toContain("Synthetic denied attempt.");
    }
  });
});
