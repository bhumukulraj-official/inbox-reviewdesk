// Capability matrix (prompt 15; ADR-003). Pure decision function — no DB,
// no HTTP, no clocks. Everything else in the app asks this module what an
// actor may do; route handlers ask for the capability, never the role.
//
// Roles are fixed by the pilot (G2): exactly one operator (full access to
// one business) and one worker (read reviews/templates, create fill drafts).
// Workers have no credential and no network entry point (G2); the kind is
// kept in the matrix so every capability decision stays explicit.

export const AUTH_ACTIONS = [
  "read_reviews",
  "replace_seed",
  "read_templates",
  "write_templates",
  "create_fill_draft",
  "save_reply_edit",
  "mark_posted",
  "unpost",
  "read_audit",
] as const;

export type AuthAction = (typeof AUTH_ACTIONS)[number];

export type Actor =
  | { kind: "operator"; actorId: string; businessId: string }
  | { kind: "worker"; actorId: string; businessId: string }
  | { kind: "anonymous" };

// The whole matrix, in one place. Adding a role or action is a deliberate
// spec change (see internal-files/04-AUTH-SESSION-PERMISSIONS.md).
const MATRIX: Record<Exclude<Actor["kind"], "anonymous">, ReadonlySet<AuthAction>> = {
  operator: new Set<AuthAction>(AUTH_ACTIONS),
  worker: new Set<AuthAction>(["read_reviews", "read_templates", "create_fill_draft"]),
};

export function can(actor: Actor, action: AuthAction, resource?: string): boolean {
  if (actor.kind === "anonymous") return false;
  if (!AUTH_ACTIONS.includes(action)) return false;
  // Resource binding: mark_posted/unpost are only ever granted for the
  // posted-mark resource; passing a different resource is denied even for
  // the operator (X-SEC1: scope is checked, not assumed).
  if (
    resource !== undefined &&
    (action === "mark_posted" || action === "unpost") &&
    resource !== "posted_mark"
  ) {
    return false;
  }
  return MATRIX[actor.kind].has(action);
}
