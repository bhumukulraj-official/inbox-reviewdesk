// Unit tests for prompt-15 auth support modules: rate limit (X-SEC3), CSRF
// origin check, Argon2id password hashing, session rotation stamp and the
// capability guard glue. Clock is injected — no sleeps (02-STANDARDS.md §S7).
import { describe, expect, it } from "vitest";

import { hashPassword, verifyPassword } from "@/domain/auth/password";
import { LoginRateLimiter } from "@/domain/auth/rate-limit";
import { assertSameOrigin } from "@/domain/auth/csrf";
import { stampSession } from "@/domain/auth/session-stamp";
import { requireCapability, AuthorizationError } from "@/domain/auth/guard";
import type { Actor } from "@/domain/auth/can";

const operator: Actor = { kind: "operator", actorId: "op-1", businessId: "biz-1" };
const worker: Actor = { kind: "worker", actorId: "svc-1", businessId: "biz-1" };
const anonymous: Actor = { kind: "anonymous" };

describe("login rate limit (X-SEC3)", () => {
  it("allows attempts below the max and blocks at the max inside the window", () => {
    const now = 0;
    const limiter = new LoginRateLimiter({ maxAttempts: 3, windowMs: 1000, now: () => now });
    expect(limiter.check("1.2.3.4").allowed).toBe(true);
    limiter.recordFailure("1.2.3.4");
    limiter.recordFailure("1.2.3.4");
    expect(limiter.check("1.2.3.4").allowed).toBe(true);
    limiter.recordFailure("1.2.3.4");
    const blocked = limiter.check("1.2.3.4");
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterMs).toBeGreaterThan(0);
  });

  it("resets the counter after the window passes (injected clock)", () => {
    let now = 0;
    const limiter = new LoginRateLimiter({ maxAttempts: 1, windowMs: 1000, now: () => now });
    limiter.recordFailure("ip-a");
    expect(limiter.check("ip-a").allowed).toBe(false);
    now = 1001;
    expect(limiter.check("ip-a").allowed).toBe(true);
  });

  it("tracks keys independently", () => {
    const limiter = new LoginRateLimiter({ maxAttempts: 1, windowMs: 1000, now: () => 0 });
    limiter.recordFailure("ip-a");
    expect(limiter.check("ip-a").allowed).toBe(false);
    expect(limiter.check("ip-b").allowed).toBe(true);
  });

  it("clears the counter after a successful login", () => {
    const limiter = new LoginRateLimiter({ maxAttempts: 1, windowMs: 1000, now: () => 0 });
    limiter.recordFailure("ip-a");
    limiter.reset("ip-a");
    expect(limiter.check("ip-a").allowed).toBe(true);
  });
});

describe("same-origin check for cookie-authenticated mutations", () => {
  const allowed = ["https://app.example.test"];

  it("allows a request whose Origin matches APP_ORIGIN", () => {
    const request = new Request("https://app.example.test/api/x", {
      method: "POST",
      headers: { origin: "https://app.example.test" },
    });
    expect(() => assertSameOrigin(request, allowed)).not.toThrow();
  });

  it("rejects a cross-origin request", () => {
    const request = new Request("https://app.example.test/api/x", {
      method: "POST",
      headers: { origin: "https://evil.example" },
    });
    expect(() => assertSameOrigin(request, allowed)).toThrow(AuthorizationError);
  });

  it("rejects a mutation without an Origin header (fail closed)", () => {
    const request = new Request("https://app.example.test/api/x", { method: "POST" });
    expect(() => assertSameOrigin(request, allowed)).toThrow(AuthorizationError);
  });
});

describe("Argon2id password hashing (02-STANDARDS.md §S1)", () => {
  it("round-trips a password and rejects the wrong one", async () => {
    const digest = await hashPassword("synthetic-correct-horse");
    expect(digest.startsWith("$argon2id$")).toBe(true);
    await expect(verifyPassword(digest, "synthetic-correct-horse")).resolves.toBe(true);
    await expect(verifyPassword(digest, "synthetic-wrong-horse")).resolves.toBe(false);
  });

  it("never stores the plaintext (digest differs per hash)", async () => {
    const a = await hashPassword("same-input");
    const b = await hashPassword("same-input");
    expect(a).not.toBe(b);
    expect(a).not.toContain("same-input");
  });
});

describe("session rotation at login", () => {
  it("stamps a fresh sessionVersion on every login", () => {
    const first = stampSession({ sub: "op-1", businessId: "biz-1" });
    const second = stampSession({ sub: "op-1", businessId: "biz-1" });
    expect(typeof first.sessionVersion).toBe("string");
    expect(first.sessionVersion).not.toBe(second.sessionVersion);
    expect(first.sub).toBe("op-1");
  });
});

describe("capability guard glue", () => {
  it("throws 401 for anonymous on any action", () => {
    expect(() => requireCapability(anonymous, "read_reviews", "review")).toThrow(
      expect.objectContaining({ status: 401 }),
    );
  });

  it("throws 403 when the capability matrix forbids the action", () => {
    expect(() => requireCapability(worker, "mark_posted", "posted_mark")).toThrow(
      expect.objectContaining({ status: 403 }),
    );
  });

  it("returns the actor when allowed and keeps the business scope", () => {
    const result = requireCapability(operator, "read_reviews", "review");
    expect(result.actor).toBe(operator);
    const workerFill = requireCapability(worker, "create_fill_draft", "draft");
    expect(workerFill.actor.businessId).toBe("biz-1");
  });
});
