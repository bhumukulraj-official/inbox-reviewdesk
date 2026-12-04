// Session → Actor resolution and the server-side route guard (prompt 15;
// ADR-003; 02-STANDARDS.md §S1). Business scope comes from the session
// only, never from request input (X-SEC1). A worker has no credential and
// no network entry point (G2), so any real session maps to operator;
// anything else is anonymous and denied (deny by default).
import type { PrismaClient } from "@/generated/prisma/client";

import { appendAudit } from "@/domain/audit/append";
import { getDb } from "@/lib/db";

import type { Actor, AuthAction } from "./can";
import { AuthorizationError, requireCapability } from "./guard";
import { createAuthOptions } from "./options";

// The explicit public allow-list (prompt 15): the login page and the
// health endpoint (which lands with prompt 16). next-auth's own endpoints
// under /api/auth/* serve the login flow and carry the library's CSRF
// protection; the matcher in src/proxy.ts mirrors this list.
export const PUBLIC_PATHS = ["/login", "/api/auth", "/api/health"] as const;

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

export type OperatorActor = Extract<Actor, { kind: "operator" }>;
export type ScopedActor = Exclude<Actor, { kind: "anonymous" }>;

export async function getSessionActor(): Promise<Actor> {
  // Dynamic import: getServerSession reads cookies via next/headers and
  // only runs inside a live request. Keeping it out of the module graph
  // lets tests import this file outside a request context.
  const { getServerSession } = await import("next-auth/next");
  const session = await getServerSession(createAuthOptions());
  if (session?.role === "operator" && session.actorId && session.businessId) {
    return { kind: "operator", actorId: session.actorId, businessId: session.businessId };
  }
  return { kind: "anonymous" };
}

export async function requireActor(): Promise<OperatorActor> {
  const actor = await getSessionActor();
  if (actor.kind !== "operator") {
    throw new AuthorizationError(401, "Authentication required");
  }
  return actor;
}

export interface GuardDeps {
  resolveActor: () => Promise<Actor>;
  getDb: () => PrismaClient;
}

export const defaultGuardDeps: GuardDeps = { resolveActor: getSessionActor, getDb };

// The guard every route handler and server action calls (02-STANDARDS.md
// §S1): deny by default, capability-checked against the matrix, business
// scope from the actor. A denied authenticated attempt appends an audit row
// (X-AUD1) carrying actor/action/resource/outcome only — never review or
// reply text (G12). Anonymous denials have no business scope to attach an
// audit row to; they surface as 401 and reach the structured log (prompt
// 16's logger).
export async function guardRoute(
  action: AuthAction,
  resource: string | undefined,
  run: (context: { actor: ScopedActor }) => Promise<Response>,
  deps: GuardDeps = defaultGuardDeps,
): Promise<Response> {
  const actor = await deps.resolveActor();
  let checked: ScopedActor;
  try {
    checked = requireCapability(actor, action, resource).actor as ScopedActor;
  } catch (error) {
    if (error instanceof AuthorizationError) {
      if (error.status === 403 && actor.kind !== "anonymous") {
        await appendAudit(deps.getDb(), {
          businessId: actor.businessId,
          actor: actor.actorId,
          action: "denied",
          resource: resource ?? "route",
          outcome: "denied",
        }).catch(() => undefined);
      }
      return authErrorResponse(error);
    }
    throw error;
  }
  return await run({ actor: checked });
}

function authErrorResponse(error: AuthorizationError): Response {
  // Minimal {code, message} envelope; prompt 16 formalises the shared error
  // envelope (its Produces list) and this will adopt it there.
  const code = error.status === 401 ? "unauthorized" : "forbidden";
  return Response.json({ code, message: error.message }, { status: error.status });
}
