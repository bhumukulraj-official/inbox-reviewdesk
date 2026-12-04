// next-auth v4 options (prompt 15; ADR-003). PLAN.md named "next-auth
// (Auth.js v5)" with a recorded fallback if beta-only; v5 is beta-only, so
// the maintained stable v4 line (4.24.15 — peers cover Next ^16 + React 19)
// is the approved mechanism. Decision recorded in _state/PROGRESS.md.
//
// Credentials provider with Argon2id verification, a per-IP login rate
// limit (X-SEC3), timing equalisation for unknown emails, and login-failure
// audit rows (X-AUD1). JWT strategy: the session is a cookie, rotated at
// every sign-in and stamped with a sessionVersion (session-stamp.ts).
import type { AuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";

import type { PrismaClient } from "@/generated/prisma/client";

import { appendAudit } from "@/domain/audit/append";
import { getDb } from "@/lib/db";

import { hashPassword, verifyPassword } from "./password";
import { LoginRateLimiter } from "./rate-limit";
import { stampSession } from "./session-stamp";

const LOGIN_MAX_ATTEMPTS = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

export interface AuthDeps {
  getDb: () => PrismaClient;
  limiter: LoginRateLimiter;
}

export const defaultAuthDeps: AuthDeps = {
  getDb,
  limiter: new LoginRateLimiter({
    maxAttempts: LOGIN_MAX_ATTEMPTS,
    windowMs: LOGIN_WINDOW_MS,
    now: () => Date.now(),
  }),
};

export interface AuthorizeUser {
  id: string;
  email: string;
  businessId: string;
}

// v4 hands authorize a plain header record with lowercase keys (it builds
// one via Object.fromEntries(await headers()) in next/index.js), so the
// limiter reads the record structurally instead of assuming DOM Headers.
export interface HeaderRecord {
  [name: string]: string | string[] | undefined;
}

function headerValue(headers: HeaderRecord | undefined, name: string): string | null {
  const value = headers?.[name];
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

// The limiter key: client IP when the platform provides one (first
// X-Forwarded-For hop, else X-Real-IP), otherwise the submitted email.
// Behind a proxy the XFF header is only as trustworthy as the proxy
// configuration (docs/operations/DEPLOYMENT.md must say so).
function limiterKey(email: string, headers: HeaderRecord | undefined): string {
  const forwarded = headerValue(headers, "x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return `ip:${first}`;
  }
  const realIp = headerValue(headers, "x-real-ip");
  if (realIp) return `ip:${realIp}`;
  return `email:${email}`;
}

// Timing equalisation: an unknown email still pays one Argon2id
// verification so response time does not reveal whether an account exists.
// The digest hashes a synthetic constant, never a credential.
let dummyDigestPromise: Promise<string> | null = null;
function dummyDigest(): Promise<string> {
  dummyDigestPromise ??= hashPassword("timing-equalizer-synthetic-constant");
  return dummyDigestPromise;
}

export async function authorizeOperator(
  credentials: Record<string, string> | undefined,
  context: { headers?: HeaderRecord } | undefined,
  deps: AuthDeps,
): Promise<AuthorizeUser | null> {
  const email = String(credentials?.email ?? "")
    .trim()
    .toLowerCase();
  const password = String(credentials?.password ?? "");
  if (!email || !password) return null;

  const key = limiterKey(email, context?.headers);
  if (!deps.limiter.check(key).allowed) {
    // Throttled: the same generic failure as a wrong password — no oracle.
    // No audit row is written here because no business was looked up; the
    // throttling itself surfaces in the structured log (prompt 16).
    return null;
  }

  const account = await deps.getDb().operatorAccount.findUnique({ where: { email } });
  if (!account) {
    await verifyPassword(await dummyDigest(), password);
    deps.limiter.recordFailure(key);
    return null;
  }

  const ok = await verifyPassword(account.passwordHash, password);
  if (!ok) {
    deps.limiter.recordFailure(key);
    try {
      await appendAudit(deps.getDb(), {
        businessId: account.businessId,
        actor: account.email,
        action: "login_failed",
        resource: "session",
        outcome: "denied",
      });
    } catch {
      // An audit write failure must not mask the (correct) login denial.
    }
    return null;
  }

  deps.limiter.reset(key);
  return { id: account.id, email: account.email, businessId: account.businessId };
}

export function createAuthOptions(deps: AuthDeps = defaultAuthDeps): AuthOptions {
  return {
    // Read at request time. undefined during `next build` is fine — v4 only
    // needs the secret when it encodes or decodes a session. The host must
    // set SESSION_SECRET (min 32 chars, validated by src/lib/env.ts).
    secret: process.env.SESSION_SECRET,
    session: { strategy: "jwt" },
    pages: { signIn: "/login" },
    providers: [
      CredentialsProvider({
        id: "credentials",
        name: "Operator",
        credentials: {
          email: { label: "Email", type: "email" },
          password: { label: "Password", type: "password" },
        },
        authorize: (credentials, req) => authorizeOperator(credentials, req, deps),
      }),
    ],
    callbacks: {
      jwt({ token, user }) {
        // Rotation at login: every sign-in stamps a fresh sessionVersion
        // (02-STANDARDS.md §S1). Later requests keep the stamped JWT.
        if (user?.businessId) {
          const stamped = stampSession({ sub: String(user.id), businessId: user.businessId });
          token.sub = stamped.sub;
          token.businessId = stamped.businessId;
          token.role = "operator";
          token.sessionVersion = stamped.sessionVersion;
        }
        return token;
      },
      session({ session, token }) {
        // The session exposes exactly what guards need — nothing else.
        session.actorId = token.sub;
        session.businessId = token.businessId;
        session.role = token.role === "operator" ? "operator" : undefined;
        return session;
      },
    },
  };
}
