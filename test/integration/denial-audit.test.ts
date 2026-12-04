// Denied-attempt audit tests (prompt 15; X-AUD1; S1 logging rules).
// Audit rows carry actor/action/resource/outcome only — never review or
// reply text (G12).
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { appendAudit } from "@/domain/audit/append";
import { AuthorizationError, requireCapability } from "@/domain/auth/guard";
import { guardRoute } from "@/domain/auth/session";
import type { Actor } from "@/domain/auth/can";
import { PrismaClient } from "@/generated/prisma/client";

import { testClient, truncateAll } from "./helpers/db";

const worker: Actor = {
  kind: "worker",
  actorId: "svc-1",
  businessId: "00000000-0000-4000-8000-000000000001",
};

let prisma: PrismaClient;
let businessId: string;

beforeAll(() => {
  prisma = testClient();
});

beforeEach(async () => {
  await truncateAll(prisma);
  const business = await prisma.business.create({
    data: { id: randomUUID(), name: "Synthetic Audit Business" },
  });
  businessId = business.id;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("denied attempts append audit rows (X-AUD1)", () => {
  it("writes an outcome=denied row when the matrix forbids the action", async () => {
    expect(() => requireCapability(worker, "mark_posted", "posted_mark")).toThrow(
      AuthorizationError,
    );
    await appendAudit(prisma, {
      businessId,
      actor: worker.actorId,
      action: "denied",
      resource: "posted_mark",
      outcome: "denied",
    });
    const rows = await prisma.auditEntry.findMany({ where: { businessId } });
    expect(rows).toHaveLength(1);
    expect(rows[0].outcome).toBe("denied");
    expect(rows[0].action).toBe("denied");
    expect(rows[0].resource).toBe("posted_mark");
    expect(rows[0].actor).toBe(worker.actorId);
  });

  it("the audit table has no column that could hold review or reply text", async () => {
    const columns = await prisma.$queryRaw<Array<{ column_name: string }>>`
      SELECT column_name FROM information_schema.columns WHERE table_name = 'audit_entry'`;
    const names = columns.map((c) => c.column_name.toLowerCase());
    const forbiddenFragments = [
      "text",
      "body",
      "reply",
      "content",
      "authorlabel",
      "externalreference",
      "password",
    ];
    for (const name of names) {
      for (const fragment of forbiddenFragments) {
        expect(name).not.toContain(fragment);
      }
    }
  });

  it("appendAudit rejects unknown actions or overlong actors at runtime", async () => {
    await expect(
      appendAudit(prisma, {
        businessId,
        actor: worker.actorId,
        // @ts-expect-error invalid action to prove the runtime allow-list
        action: "review_text_dump",
        resource: "review",
        outcome: "denied",
      }),
    ).rejects.toThrow(/action/i);
    await expect(
      appendAudit(prisma, {
        businessId,
        actor: "x".repeat(121),
        action: "denied",
        resource: "review",
        outcome: "denied",
      }),
    ).rejects.toThrow(/actor/i);
  });
});

describe("guardRoute denial path (X-AUD1, X-SEC1)", () => {
  it("returns 403 and appends a denied audit row for a forbidden action", async () => {
    const workerActor: Actor = { kind: "worker", actorId: "svc-1", businessId };
    const response = await guardRoute(
      "mark_posted",
      "posted_mark",
      async () => Response.json({ ok: true }),
      { resolveActor: async () => workerActor, getDb: () => prisma },
    );
    expect(response.status).toBe(403);
    const rows = await prisma.auditEntry.findMany({ where: { businessId } });
    expect(rows).toHaveLength(1);
    expect(rows[0].outcome).toBe("denied");
    expect(rows[0].action).toBe("denied");
    expect(rows[0].resource).toBe("posted_mark");
    expect(rows[0].actor).toBe("svc-1");
  });

  it("returns 401 for anonymous and appends no audit row (no business scope)", async () => {
    const response = await guardRoute(
      "read_reviews",
      "review",
      async () => Response.json({ ok: true }),
      { resolveActor: async () => ({ kind: "anonymous" }), getDb: () => prisma },
    );
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({
      code: "unauthorized",
      message: "Authentication required",
    });
    await expect(prisma.auditEntry.count()).resolves.toBe(0);
  });

  it("runs the handler for an allowed capability with the session's business scope", async () => {
    const operatorActor: Actor = { kind: "operator", actorId: "op-1", businessId };
    const response = await guardRoute(
      "read_reviews",
      "review",
      async ({ actor }) => Response.json({ ok: true, scoped: actor.businessId === businessId }),
      { resolveActor: async () => operatorActor, getDb: () => prisma },
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true, scoped: true });
    await expect(prisma.auditEntry.count()).resolves.toBe(0);
  });
});
