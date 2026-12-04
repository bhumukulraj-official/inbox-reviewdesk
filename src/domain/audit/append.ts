// Audit writer — prompt 15 minimal version. Prompt 16 formalises it
// ("an appendAudit() writer that cannot receive review text by type").
// Rows carry actor/action/resource/outcome only — never review or reply
// text (G12; 02-STANDARDS.md §S1 logging). The table is append-only: DB
// triggers reject UPDATE and DELETE (migration 20261204011000).
import { randomUUID } from "node:crypto";

import type { PrismaClient } from "@/generated/prisma/client";

// Prompt 15 needs exactly these two actions; later prompts extend the list
// deliberately (seed import, template edit, reply edit, posted, unposted —
// 02-STANDARDS.md §S1). Unknown actions are rejected at runtime so a typo
// can never smuggle free text into the audit table.
export const AUDIT_ACTIONS = ["denied", "login_failed"] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AUDIT_OUTCOMES = ["success", "denied"] as const;
export type AuditOutcomeValue = (typeof AUDIT_OUTCOMES)[number];

export interface AuditRow {
  businessId: string;
  actor: string;
  action: AuditAction;
  resource: string;
  outcome: AuditOutcomeValue;
}

const MAX_ACTOR_LENGTH = 120;
const MAX_RESOURCE_LENGTH = 40;

export async function appendAudit(prisma: PrismaClient, row: AuditRow): Promise<void> {
  if (row.actor.length === 0 || row.actor.length > MAX_ACTOR_LENGTH) {
    throw new Error(`actor must be 1..${MAX_ACTOR_LENGTH} characters`);
  }
  if (!AUDIT_ACTIONS.includes(row.action)) {
    throw new Error(`action must be one of: ${AUDIT_ACTIONS.join(", ")}`);
  }
  if (row.resource.length === 0 || row.resource.length > MAX_RESOURCE_LENGTH) {
    throw new Error(`resource must be 1..${MAX_RESOURCE_LENGTH} characters`);
  }
  if (!AUDIT_OUTCOMES.includes(row.outcome)) {
    throw new Error("outcome must be success or denied");
  }
  await prisma.auditEntry.create({
    data: {
      id: randomUUID(),
      businessId: row.businessId,
      actor: row.actor,
      action: row.action,
      resource: row.resource,
      outcome: row.outcome,
    },
  });
}
