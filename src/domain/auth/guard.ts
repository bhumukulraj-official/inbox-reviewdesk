// Authorization errors and capability-guard glue (prompt 15; ADR-003;
// 02-STANDARDS.md §S1). One error type keeps route handlers honest: denied
// means 401 or 403, never a silent success. Messages are generic — they
// never echo what the caller tried to reach (G12: no sensitive text in
// error paths).

import { can, type Actor, type AuthAction } from "./can";

export class AuthorizationError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "AuthorizationError";
    this.status = status;
  }
}

// Thin glue over the capability matrix (can.ts): 401 for anonymous callers,
// 403 when the matrix forbids the action (X-SEC1). Resource binding lives
// in the matrix; this guard only enforces its answer and preserves the
// actor identity (including businessId) untouched.
export function requireCapability<TActor extends Actor>(
  actor: TActor,
  action: string,
  resource?: string,
): { actor: TActor & { businessId?: string } } {
  if (actor.kind === "anonymous") {
    throw new AuthorizationError(401, "Authentication required");
  }
  if (!can(actor, action as AuthAction, resource)) {
    throw new AuthorizationError(403, "Not allowed");
  }
  return { actor };
}
