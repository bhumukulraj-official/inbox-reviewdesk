// Audit writer — formalised in prompt 16 ("an appendAudit() writer that
// cannot receive review text by type"). Rows carry actor/action/resource/
// outcome only — never review or reply text (G12; 02-STANDARDS.md §S1
// logging). The action list is closed and typed: adding an action is a
// deliberate code change, and AuditRow has no home for text, so review or
// reply content cannot reach the table even by accident. The table is
// append-only: DB triggers reject UPDATE and DELETE (migration
// 20261204011000).
import type { Prisma } from "@/generated/prisma/client";

import { uuidIds } from "@/lib/ids";

// 02-STANDARDS.md §S1 audit actions: seed import, template edits, reply
// edits, posted/unposted, denied attempts — plus login failures from
// prompt 15. Unknown actions are rejected at runtime so a typo can never
// smuggle free text into the audit table.
export const AUDIT_ACTIONS = [
  "seed_import",
  "template_edit",
  "reply_edit",
  "posted",
  "unposted",
  "denied",
  "login_failed",
] as const;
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

export interface AppendAuditDeps {
  /** Injected ID source (prompt 16); defaults to the uuid generator. */
  newId?: () => string;
}

const MAX_ACTOR_LENGTH = 120;
const MAX_RESOURCE_LENGTH = 40;

// Accepts a transaction client as well as the plain client (a PrismaClient
// is structurally assignable), so feature imports write their audit row
// inside the same transaction as their data (prompt 20).
export async function appendAudit(
  prisma: Prisma.TransactionClient,
  row: AuditRow,
  deps: AppendAuditDeps = {},
): Promise<void> {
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
      id: (deps.newId ?? uuidIds.newId)(),
      businessId: row.businessId,
      actor: row.actor,
      action: row.action,
      resource: row.resource,
      outcome: row.outcome,
    },
  });
}
