// Integration gap tests for the platform surfaces (prompt 51; X-AUD1,
// X-SEC). These cover the branches the coverage report flagged: the
// audit writer's resource validation, the best-effort denial-audit
// swallow in guardRoute (an audit write failure must never change the
// HTTP answer), and the fail-closed login when a stored digest is
// corrupted. Real PostgreSQL, truncated per test; synthetic data only;
// the clock and IDs are injected.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { Actor } from "@/domain/auth/can";
import { authorizeOperator } from "@/domain/auth/options";
import { LoginRateLimiter } from "@/domain/auth/rate-limit";
import { guardRoute } from "@/domain/auth/session";
import { appendAudit } from "@/domain/audit/append";
import { PrismaClient } from "@/generated/prisma/client";

import { testClient, truncateAll } from "./helpers/db";

const FIXED_NOW = new Date("2026-11-01T09:00:00Z");

let prisma: PrismaClient;
let businessA: string;

beforeAll(() => {
  prisma = testClient();
});

beforeEach(async () => {
  await truncateAll(prisma);
  const business = await prisma.business.create({
    data: { id: randomUUID(), name: "Synthetic Platform-Gaps Business" },
  });
  businessA = business.id;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("audit writer resource validation (X-AUD1)", () => {
  const baseRow = () => ({
    businessId: businessA,
    actor: randomUUID(),
    action: "posted" as const,
    resource: "",
    outcome: "success" as const,
  });

  it("rejects an empty resource before writing anything", async () => {
    await expect(appendAudit(prisma, baseRow())).rejects.toThrow(/resource/);
    expect(await prisma.auditEntry.count()).toBe(0);
  });

  it("rejects an oversize resource (the column is bounded) before writing", async () => {
    await expect(appendAudit(prisma, { ...baseRow(), resource: "x".repeat(41) })).rejects.toThrow(
      /resource/,
    );
    expect(await prisma.auditEntry.count()).toBe(0);
  });

  it("accepts a resource at the exact bound and writes the row", async () => {
    const row = { ...baseRow(), resource: "x".repeat(40) };
    await appendAudit(prisma, row);
    const written = await prisma.auditEntry.findFirstOrThrow({ where: { businessId: businessA } });
    expect(written.resource).toBe("x".repeat(40));
    expect(written.action).toBe("posted");
    expect(written.outcome).toBe("success");
  });
});

describe("denial audit is best-effort (X-AUD1, S1)", () => {
  it("still returns 403 when the audit write itself fails", async () => {
    const worker: Actor = { kind: "worker", actorId: randomUUID(), businessId: businessA };
    // mark_posted is forbidden for the worker; the resource is oversize,
    // so appendAudit rejects — the swallow must keep the HTTP answer.
    const response = await guardRoute(
      "mark_posted",
      "y".repeat(41),
      async () => new Response("should never run"),
      { resolveActor: async () => worker, getDb: () => prisma },
    );
    expect(response.status).toBe(403);
    expect(await prisma.auditEntry.count()).toBe(0);
  });
});

describe("corrupted stored digest fails closed (X-SEC)", () => {
  it("denies the login, audits the failure and never echoes the password", async () => {
    const email = "corrupt-digest@synthetic.test";
    const password = "Synthetic-password-1";
    await prisma.operatorAccount.create({
      data: {
        id: randomUUID(),
        businessId: businessA,
        email,
        // Not a valid Argon2id digest: verify() must throw and the
        // credential check must fail closed (no crash, no oracle).
        passwordHash: "not-a-valid-argon2id-digest",
      },
    });

    const result = await authorizeOperator({ email, password }, undefined, {
      getDb: () => prisma,
      limiter: new LoginRateLimiter({
        maxAttempts: 5,
        windowMs: 60_000,
        now: () => FIXED_NOW.getTime(),
      }),
    });
    expect(result).toBeNull();

    const rows = await prisma.auditEntry.findMany({ where: { businessId: businessA } });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.action).toBe("login_failed");
    const serialized = JSON.stringify(rows);
    expect(serialized).not.toContain(password);
    expect(serialized).not.toContain("not-a-valid-argon2id-digest");
  });
});
