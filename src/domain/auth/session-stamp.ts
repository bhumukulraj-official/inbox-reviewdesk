// Session rotation stamp (prompt 15; 02-STANDARDS.md §S1 "rotation at
// login"). next-auth v4 issues a fresh JWT cookie at every sign-in; this
// stamp adds an app-level sessionVersion tying a session to one login
// event, so a session can later be revoked server-side if needed.
import { randomUUID } from "node:crypto";

export interface SessionClaims {
  sub: string;
  businessId: string;
}

export interface StampedSession extends SessionClaims {
  sessionVersion: string;
}

export function stampSession(claims: SessionClaims): StampedSession {
  return { ...claims, sessionVersion: randomUUID() };
}
