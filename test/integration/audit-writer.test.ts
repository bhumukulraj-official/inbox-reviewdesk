// Formalised audit writer tests (prompt 16; S1 audit actions: seed import,
// template edits, reply edits, posted/unposted, denied attempts; the writer
// cannot receive review text by type). Synthetic data only.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { appendAudit, AUDIT_ACTIONS, AUDIT_OUTCOMES } from "@/domain/audit/append";
import { PrismaClient } from "@/generated/prisma/client";

import { testClient, truncateAll } from "./helpers/db";

const SAMPLE_REVIEW = "Synthetic review text that must never reach an audit row.";
const FIXED_ID = "22222222-2222-4222-8222-222222222222";

let prisma: PrismaClient;
let businessId: string;

beforeAll(() => {
  prisma = testClient();
});

beforeEach(async () => {
  await truncateAll(prisma);
  const business = await prisma.business.create({
    data: { id: randomUUID(), name: "Synthetic Audit Writer Business" },
  });
  businessId = business.id;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("appendAudit (formalised writer)", () => {
  it("covers the full required action list", async () => {
    expect(AUDIT_ACTIONS).toEqual([
      "seed_import",
      "template_edit",
      "reply_edit",
      "posted",
      "unposted",
      "denied",
      "login_failed",
    ]);
    for (const action of AUDIT_ACTIONS) {
      const outcome = action === "denied" || action === "login_failed" ? "denied" : "success";
      await appendAudit(prisma, {
        businessId,
        actor: "op-1",
        action,
        resource: "review",
        outcome,
      });
    }
    await expect(prisma.auditEntry.count({ where: { businessId } })).resolves.toBe(
      AUDIT_ACTIONS.length,
    );
    expect(AUDIT_OUTCOMES).toEqual(["success", "denied"]);
  });

  it("cannot receive review text by type — excess properties are a compile error", async () => {
    await expect(async () => {
      await appendAudit(prisma, {
        businessId,
        actor: "op-1",
        action: "posted",
        resource: "posted_mark",
        outcome: "success",
        // @ts-expect-error AuditRow is a closed shape: review text has no home.
        text: SAMPLE_REVIEW,
      });
    }).not.toThrow();
    const rows = await prisma.auditEntry.findMany({ where: { businessId } });
    expect(rows).toHaveLength(1);
    expect(rows[0].action).toBe("posted");
  });

  it("uses the injected ID source and defaults to uuids", async () => {
    await appendAudit(
      prisma,
      {
        businessId,
        actor: "op-1",
        action: "reply_edit",
        resource: "reply_draft",
        outcome: "success",
      },
      { newId: () => FIXED_ID },
    );
    await appendAudit(prisma, {
      businessId,
      actor: "op-1",
      action: "unposted",
      resource: "posted_mark",
      outcome: "denied",
    });
    // Look each row up by its own key rather than by createdAt: two rows
    // written in the same millisecond have no deterministic timestamp
    // order, and the assertion must not depend on it.
    const injected = await prisma.auditEntry.findUnique({ where: { id: FIXED_ID } });
    expect(injected?.action).toBe("reply_edit");
    const generated = await prisma.auditEntry.findFirst({
      where: { businessId, action: "unposted" },
    });
    expect(generated?.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(generated?.id).not.toBe(FIXED_ID);
  });

  it("still rejects unknown actions and outcomes at runtime", async () => {
    await expect(
      appendAudit(prisma, {
        businessId,
        actor: "op-1",
        // @ts-expect-error not an audit action
        action: "review_text_dump",
        resource: "review",
        outcome: "denied",
      }),
    ).rejects.toThrow(/action/i);
    await expect(
      appendAudit(prisma, {
        businessId,
        actor: "op-1",
        action: "posted",
        resource: "posted_mark",
        // @ts-expect-error not an audit outcome
        outcome: "maybe",
      }),
    ).rejects.toThrow(/outcome/i);
  });
});
