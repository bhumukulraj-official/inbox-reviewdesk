// Request-ID middleware tests (prompt 16; 02-STANDARDS.md §S5 request
// IDs). Exercises the proxy directly: the anonymous redirect to /login
// carries x-request-id, untrustworthy incoming IDs are replaced with a
// fresh uuid, and the matcher keeps the public allow-list (login page,
// auth endpoints, health probes) out of the protected set. next-auth's
// withAuth only decodes the session cookie — no Argon2id/Prisma graph is
// loaded here, mirroring the proxy's bundle constraint.
import { beforeAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";

const FIXED_ID = "req-fixed-id-1";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

type ProxyFn = (request: NextRequest) => Promise<Response | undefined>;

let proxy: ProxyFn;
let matcher: RegExp;

function request(path: string, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest(`http://localhost:3000${path}`, { headers });
}

beforeAll(async () => {
  // withAuth captures the secret when the module is constructed, so the
  // environment must be in place before the dynamic import below. The
  // value is a synthetic ci-only fixture (the secret-scan allow-list
  // recognises it), never a real credential.
  process.env.SESSION_SECRET = "unit-test-secret-value-ci-only-0123456789abcdef";
  const proxyModule = await import("@/proxy");
  proxy = proxyModule.default;
  // Emulate how Next anchors the matcher pattern when routing requests.
  matcher = new RegExp(`^(?:${proxyModule.config.matcher[0]})$`);
});

describe("proxy request ID (S5)", () => {
  it("stamps the incoming request ID on the anonymous redirect", async () => {
    const response = await proxy(request("/", { "x-request-id": FIXED_ID }));
    expect(response?.status).toBe(307);
    expect(response?.headers.get("location")).toContain("/login?callbackUrl=%2F");
    expect(response?.headers.get("x-request-id")).toBe(FIXED_ID);
  });

  it("replaces a missing or untrustworthy incoming ID with a fresh one", async () => {
    const missing = await proxy(request("/"));
    expect(missing?.headers.get("x-request-id")).toMatch(UUID_PATTERN);
    const hostile = await proxy(request("/", { "x-request-id": "bad id/../traversal" }));
    expect(hostile?.headers.get("x-request-id")).toMatch(UUID_PATTERN);
    expect(hostile?.headers.get("x-request-id")).not.toBe("bad id/../traversal");
  });

  it("keeps the public allow-list out of the protected matcher", () => {
    expect(matcher.test("/login")).toBe(false);
    expect(matcher.test("/api/auth/csrf")).toBe(false);
    expect(matcher.test("/health/live")).toBe(false);
    expect(matcher.test("/health/ready")).toBe(false);
    expect(matcher.test("/")).toBe(true);
    expect(matcher.test("/api/seed")).toBe(true);
  });
});
