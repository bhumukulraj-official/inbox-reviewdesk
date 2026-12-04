// Login authorize wiring tests (prompt 15; X-SEC3 rate limit + X-AUD1
// login-failure audit). Deps are injected: the disposable test database and
// a limiter on a fake clock — no sleeps, no dev-DB writes. Synthetic
// credentials only; passwords are never printed.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { AuthOptions } from "next-auth";

import { createAuthOptions } from "@/domain/auth/options";
import { LoginRateLimiter } from "@/domain/auth/rate-limit";
import { PrismaClient } from "@/generated/prisma/client";

import { provisionOperator } from "../../scripts/provision-operator";
import { testClient, truncateAll } from "./helpers/db";

const FIXED_NOW = new Date("2026-11-01T09:00:00Z");
const EMAIL = "operator@synthetic.test";
const PASSWORD = "synthetic-correct-horse-battery";
const WRONG = "synthetic-wrong-horse";

type AuthorizeFn = (
  credentials: Record<string, string> | undefined,
  req?: { headers?: Record<string, string> },
) => Promise<{ id: string; email: string; businessId: string } | null>;

function authorizeFrom(options: AuthOptions): AuthorizeFn {
  // v4's Credentials() factory keeps the user config under `.options` and
  // merges it into the provider at request time (core/lib/providers.js);
  // the top-level authorize is an enumeration stub that always returns
  // null. Read the nested authorize so this test exercises the wired
  // provider, not the stub.
  const raw = options.providers?.[0] as unknown as
    { options?: { authorize?: AuthorizeFn }; authorize?: AuthorizeFn } | undefined;
  const authorize = raw?.options?.authorize ?? raw?.authorize;
  if (!authorize) throw new Error("credentials provider not wired");
  return authorize;
}

function headersWith(ip: string): { headers: Record<string, string> } {
  // v4 passes the internal request headers as a plain record with
  // lowercase keys — mirror that shape here.
  return { headers: { "x-forwarded-for": ip } };
}

let prisma: PrismaClient;
let fakeNow = 0;
let limiter: LoginRateLimiter;

beforeAll(() => {
  prisma = testClient();
});

beforeEach(async () => {
  await truncateAll(prisma);
  fakeNow = 0;
  limiter = new LoginRateLimiter({ maxAttempts: 3, windowMs: 60_000, now: () => fakeNow });
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function provision(): Promise<void> {
  await provisionOperator({
    prisma,
    email: EMAIL,
    businessName: "Synthetic Login Business",
    password: PASSWORD,
    newId: () => randomUUID(),
    now: () => FIXED_NOW,
  });
}

function authOptions(): AuthOptions {
  return createAuthOptions({ getDb: () => prisma, limiter });
}

describe("authorize wiring (X-SEC3, X-AUD1)", () => {
  it("returns the scoped user for correct credentials", async () => {
    await provision();
    const authorize = authorizeFrom(authOptions());
    const user = await authorize({ email: EMAIL, password: PASSWORD }, headersWith("203.0.113.10"));
    const account = await prisma.operatorAccount.findUniqueOrThrow({ where: { email: EMAIL } });
    expect(user?.id).toBe(account.id);
    expect(user?.businessId).toBe(account.businessId);
    // A successful login writes no audit row and clears the counter.
    await expect(prisma.auditEntry.count()).resolves.toBe(0);
    expect(limiter.check("ip:203.0.113.10").allowed).toBe(true);
  });

  it("denies a wrong password, audits the failure and clears on success", async () => {
    await provision();
    const authorize = authorizeFrom(authOptions());
    const context = headersWith("203.0.113.11");
    expect(await authorize({ email: EMAIL, password: WRONG }, context)).toBeNull();

    const rows = await prisma.auditEntry.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0].action).toBe("login_failed");
    expect(rows[0].outcome).toBe("denied");
    expect(rows[0].resource).toBe("session");
    expect(rows[0].actor).toBe(EMAIL);
    expect(rows[0].businessId).toBeTruthy();
    // One of three attempts used.
    expect(limiter.check("ip:203.0.113.11").allowed).toBe(true);

    expect(await authorize({ email: EMAIL, password: PASSWORD }, context)).toBeTruthy();
    expect(limiter.check("ip:203.0.113.11").allowed).toBe(true);
  });

  it("throttles after maxAttempts failures — even correct credentials are denied while throttled", async () => {
    await provision();
    const authorize = authorizeFrom(authOptions());
    const context = headersWith("203.0.113.12");
    for (let i = 0; i < 3; i += 1) {
      expect(await authorize({ email: EMAIL, password: WRONG }, context)).toBeNull();
    }
    expect(limiter.check("ip:203.0.113.12").allowed).toBe(false);
    // Generic failure, no oracle: correct credentials are also denied.
    expect(await authorize({ email: EMAIL, password: PASSWORD }, context)).toBeNull();
    // After the window passes, attempts are allowed again.
    fakeNow = 60_001;
    expect(await authorize({ email: EMAIL, password: PASSWORD }, context)).toBeTruthy();
  });

  it("denies an unknown email without an audit row (no business scope) and still counts the failure", async () => {
    await provision();
    const authorize = authorizeFrom(authOptions());
    const context = headersWith("203.0.113.13");
    expect(await authorize({ email: "ghost@synthetic.test", password: WRONG }, context)).toBeNull();
    await expect(prisma.auditEntry.count()).resolves.toBe(0);
    expect(limiter.check("ip:203.0.113.13").allowed).toBe(true);
  });

  it("falls back to the email key when no IP header is present", async () => {
    await provision();
    const authorize = authorizeFrom(authOptions());
    for (let i = 0; i < 3; i += 1) {
      expect(await authorize({ email: EMAIL, password: WRONG }, undefined)).toBeNull();
    }
    // The three failures landed on the email key, not any IP key.
    expect(limiter.check(`email:${EMAIL}`).allowed).toBe(false);
    expect(limiter.check("ip:203.0.113.14").allowed).toBe(true);
  });

  it("denies empty credentials without touching the limiter", async () => {
    await provision();
    const authorize = authorizeFrom(authOptions());
    expect(await authorize({ email: "", password: "" }, headersWith("203.0.113.15"))).toBeNull();
    expect(limiter.check("ip:203.0.113.15").allowed).toBe(true);
    await expect(prisma.auditEntry.count()).resolves.toBe(0);
  });
});
