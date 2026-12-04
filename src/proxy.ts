// Route protection (prompt 15; ADR-003): everything except the explicit
// public allow-list (PUBLIC_PATHS in src/lib/http.ts — login page,
// next-auth endpoints, health probes) requires a session; anonymous
// callers are redirected to /login. Per-route guards add the capability
// check on top (02-STANDARDS.md §S1).
//
// Prompt 16 adds the request ID: every response the proxy itself produces
// (the anonymous redirect) carries x-request-id so log correlation
// survives the hop; an incoming ID is trusted only in the documented token
// shape and anything else is replaced. Static security headers (CSP, HSTS,
// nosniff, referrer, frame restrictions) come from next.config.ts and
// cover every response, including pages the proxy passes through.
//
// Deliberately does NOT import the auth options graph (Argon2id, Prisma):
// the proxy only needs the secret and the sign-in page to decode the
// session cookie. Named proxy.ts per the Next 16 convention (the former
// middleware.ts); withAuth comes from next-auth/middleware unchanged.
import type { NextFetchEvent, NextRequest } from "next/server";
import { withAuth } from "next-auth/middleware";

import { resolveRequestId } from "@/lib/http";

// withAuth's declared request type (NextRequestWithAuth) only adds a
// `nextauth` property that the library itself attaches; the runtime reads
// cookies and the URL only, so the wider NextRequest type is honest here.
type SessionCheck = (request: NextRequest, event?: NextFetchEvent) => Promise<Response | undefined>;

const checkSession = withAuth({
  secret: process.env.SESSION_SECRET,
  pages: { signIn: "/login" },
}) as unknown as SessionCheck;

export default async function proxy(
  request: NextRequest,
  event?: NextFetchEvent,
): Promise<Response | undefined> {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));
  const response = await checkSession(request, event);
  if (!response) return undefined; // authorized: the page/API responds itself
  response.headers.set("x-request-id", requestId);
  return response;
}

export const config = {
  // The matcher mirrors PUBLIC_PATHS (src/lib/http.ts): login page,
  // next-auth endpoints and the /health probes stay public; assets are
  // excluded so static files never hit the session check.
  matcher: [
    "/((?!api/auth|health(?:/|$)|login|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|mjs|map|txt|xml|json|woff|woff2)$).*)",
  ],
};
