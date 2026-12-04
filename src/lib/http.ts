// Pure HTTP helpers (prompt 16): the public-path allow-list, request IDs
// and the same-origin CORS default. Kept free of domain imports so the
// proxy (src/proxy.ts) can use it without pulling auth, Argon2id or Prisma
// into the proxy bundle — and free of node: builtins so it also runs in
// the proxy's edge-style runtime (globalThis.crypto is available in both
// the Node server and the proxy runtime).

// The explicit public allow-list (prompt 15; extended by prompt 16 with
// the health probes, which replace the former /api/health placeholder).
// Everything else requires a session.
export const PUBLIC_PATHS = ["/login", "/api/auth", "/health"] as const;

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

export function newRequestId(): string {
  return globalThis.crypto.randomUUID();
}

// An incoming x-request-id is only trusted when it is a short token with
// no path or header-injection characters; anything else is replaced with a
// fresh uuid so a client cannot poison log correlation.
export function resolveRequestId(incoming: string | null | undefined): string {
  if (incoming !== null && incoming !== undefined && REQUEST_ID_PATTERN.test(incoming)) {
    return incoming;
  }
  return newRequestId();
}

// CORS is same-origin by default (§S1 transport and headers): no
// Access-Control-* header is emitted unless the origin is on an explicit
// allow-list, which stays empty for the pilot (no cross-origin consumer
// exists — a public client portal is out of scope).
export function corsHeaders(
  origin: string | null,
  allowedOrigins: readonly string[],
): Record<string, string> {
  if (origin !== null && allowedOrigins.includes(origin)) {
    return { "Access-Control-Allow-Origin": origin };
  }
  return {};
}
