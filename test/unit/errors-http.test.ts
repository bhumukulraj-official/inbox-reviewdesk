// Error envelope + HTTP helper tests (prompt 16; 02-STANDARDS.md §S6 one
// envelope, status mapping; §S1 headers/CORS). Synthetic data only.
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { AuthorizationError } from "@/domain/auth/guard";
import { HttpError, mapErrorToResponse } from "@/lib/errors";
import { corsHeaders, isPublicPath, PUBLIC_PATHS, resolveRequestId } from "@/lib/http";
import { StaleVersionError } from "@/domain/reply/assert-version";

async function bodyOf(response: Response): Promise<Record<string, unknown>> {
  return (await response.json()) as Record<string, unknown>;
}

describe("error envelope status mapping (S6)", () => {
  it("maps 400/401/403/404/409/422/429 and never leaks internals", async () => {
    const cases: Array<{ error: unknown; status: number; code: string }> = [
      {
        error: new HttpError(400, "malformed_request", "Request body could not be read."),
        status: 400,
        code: "malformed_request",
      },
      {
        error: new AuthorizationError(401, "Authentication required"),
        status: 401,
        code: "unauthorized",
      },
      { error: new AuthorizationError(403, "Not allowed"), status: 403, code: "forbidden" },
      { error: new HttpError(404, "not_found", "Not found."), status: 404, code: "not_found" },
      { error: new StaleVersionError(2, 3), status: 409, code: "stale_version" },
      {
        error: z.string().max(2).safeParse("too-long-string").error as z.ZodError,
        status: 422,
        code: "validation_failed",
      },
      {
        error: new HttpError(429, "rate_limited", "Too many attempts."),
        status: 429,
        code: "rate_limited",
      },
    ];
    for (const testCase of cases) {
      const response = mapErrorToResponse(testCase.error);
      expect(response.status).toBe(testCase.status);
      const body = await bodyOf(response);
      expect(body.code).toBe(testCase.code);
      expect(typeof body.message).toBe("string");
      expect((body.message as string).length).toBeGreaterThan(0);
      // No stack traces, SQL or fixture contents in any error body.
      const raw = JSON.stringify(body);
      expect(raw).not.toContain("at ");
      expect(raw.toLowerCase()).not.toContain("select");
      expect(raw).not.toContain("postgresql://");
    }
  });

  it("maps an unknown error to a generic 500 without echoing it", async () => {
    const response = mapErrorToResponse(
      new Error("SQL INSERT INTO review ... secret fixture text"),
    );
    expect(response.status).toBe(500);
    const body = await bodyOf(response);
    expect(body).toEqual({ code: "internal_error", message: "Internal error" });
  });

  it("422 details carry zod path/code/message but never received values", async () => {
    const error = z
      .object({ name: z.string().max(3) })
      .safeParse({ name: "a-value-that-is-far-too-long" }).error as z.ZodError;
    const response = mapErrorToResponse(error);
    expect(response.status).toBe(422);
    const body = await bodyOf(response);
    const details = body.details as Array<{
      path: Array<string | number>;
      code: string;
      message: string;
    }>;
    expect(Array.isArray(details)).toBe(true);
    expect(details[0].path).toContain("name");
    const raw = JSON.stringify(details);
    expect(raw).not.toContain("a-value-that-is-far-too-long");
  });

  it("keeps the exact prompt-15 guard bodies (401 anonymous)", async () => {
    const response = mapErrorToResponse(new AuthorizationError(401, "Authentication required"));
    expect(await bodyOf(response)).toEqual({
      code: "unauthorized",
      message: "Authentication required",
    });
  });
});

describe("http helpers", () => {
  it("exposes the public allow-list: login, auth endpoints and health", () => {
    expect(PUBLIC_PATHS).toEqual(["/login", "/api/auth", "/health"]);
    expect(isPublicPath("/login")).toBe(true);
    expect(isPublicPath("/api/auth/csrf")).toBe(true);
    expect(isPublicPath("/health/live")).toBe(true);
    expect(isPublicPath("/health/ready")).toBe(true);
    expect(isPublicPath("/")).toBe(false);
    expect(isPublicPath("/api/seed")).toBe(false);
    expect(isPublicPath("/loginpage")).toBe(false);
    expect(isPublicPath("/healthcheck")).toBe(false);
  });

  it("resolves request IDs: valid incoming passes, invalid or missing regenerates", () => {
    expect(resolveRequestId("abc-123_XY")).toBe("abc-123_XY");
    const regenerated = resolveRequestId(null);
    expect(regenerated).toMatch(/^[0-9a-f-]{36}$/);
    expect(regenerated).not.toBe(resolveRequestId("null"));
    expect(resolveRequestId("with spaces and/../traversal")).toMatch(/^[0-9a-f-]{36}$/);
    expect(resolveRequestId("x".repeat(129))).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("CORS defaults to same-origin: no allow header unless explicitly allowed", () => {
    expect(corsHeaders("https://evil.example", [])).toEqual({});
    expect(corsHeaders("https://app.example.test", ["https://app.example.test"])).toEqual({
      "Access-Control-Allow-Origin": "https://app.example.test",
    });
    expect(corsHeaders(null, ["https://app.example.test"])).toEqual({});
  });
});
