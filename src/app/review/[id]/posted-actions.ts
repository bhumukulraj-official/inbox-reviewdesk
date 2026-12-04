"use server";

// F4 server actions (prompt 23): confirm a posted mark or reverse it.
// The confirmation is enforced server-side (rules.ts z.literal(true));
// the UI dialog is only where the operator types it. Same-origin is
// enforced like the other actions; reference and reason text are never
// logged — codes and outcomes only (G12). Result shapes are derived by
// the client with Awaited<ReturnType<…>>.
import { headers } from "next/headers";

import { assertSameOrigin } from "@/domain/auth/csrf";
import { AuthorizationError } from "@/domain/auth/guard";
import { getSessionActor } from "@/domain/auth/session";
import { StaleVersionError } from "@/domain/reply/assert-version";
import { markPosted, unpost } from "@/domain/posted/marks";
import { getDb } from "@/lib/db";
import { resolveRequestId } from "@/lib/http";
import { createLogger } from "@/lib/logger";

async function guardOrigin(): Promise<void> {
  const headerList = await headers();
  const origin = headerList.get("origin");
  const request = new Request("http://localhost/", {
    headers: origin === null ? {} : { origin },
  });
  assertSameOrigin(request, [process.env.APP_ORIGIN ?? "http://localhost:3000"]);
}

export interface MarkPostedInput {
  confirmed: boolean;
  externalReference?: string;
  postedAt?: string;
}

export async function confirmPosted(
  replyId: string,
  expectedVersion: number,
  input: MarkPostedInput,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const logger = createLogger({
    requestId: resolveRequestId((await headers()).get("x-request-id")),
  });
  try {
    await guardOrigin();
    const actor = await getSessionActor();
    await markPosted(getDb(), actor, replyId, expectedVersion, {
      confirmed: input.confirmed,
      externalReference: input.externalReference ?? null,
      postedAt: input.postedAt ? new Date(input.postedAt) : null,
    });
    // Outcome only — never the reference text (G12).
    logger.info("posted_mark", { outcome: "posted" });
    return { ok: true };
  } catch (error) {
    return { ok: false, message: postedFailure(error, logger) };
  }
}

export async function reversePosted(
  replyId: string,
  expectedVersion: number,
  expectedMarkId: string,
  reason: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const logger = createLogger({
    requestId: resolveRequestId((await headers()).get("x-request-id")),
  });
  try {
    await guardOrigin();
    const actor = await getSessionActor();
    await unpost(getDb(), actor, replyId, expectedVersion, expectedMarkId, reason);
    logger.info("posted_mark", { outcome: "unposted" });
    return { ok: true };
  } catch (error) {
    return { ok: false, message: postedFailure(error, logger) };
  }
}

// Typed failures map to operator-facing sentences; anything unexpected is
// one generic, retryable line. No reference or reason text reaches the UI
// result or the log (G12).
function postedFailure(error: unknown, logger: ReturnType<typeof createLogger>): string {
  if (error instanceof StaleVersionError) {
    logger.warn("posted_mark_stale", {
      expected: error.expectedVersion,
      actual: error.actualVersion,
    });
    return "This reply changed since it loaded. Reload the page and try again.";
  }
  if (error instanceof AuthorizationError) {
    logger.warn("posted_mark_denied", { status: error.status });
    return error.message;
  }
  if (
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    "code" in error &&
    "message" in error
  ) {
    const http = error as { status: number; code: string; message: string };
    logger.warn("posted_mark_denied", { status: http.status, code: http.code });
    if (http.status === 404) return "Reply not found.";
    if (http.code === "already_posted")
      return "This reply is already marked as posted. Reload the page.";
    if (http.code === "not_posted") return "This reply is not marked as posted. Reload the page.";
    if (http.code === "confirmation_required") {
      return "Confirmation is required: check the posted confirmation to continue.";
    }
    if (http.code === "invalid_reference")
      return "External reference is not valid — 200 characters max.";
    if (http.code === "invalid_posted_at")
      return "Posted date must be a real date, not in the future.";
    if (http.code === "reason_required") return "An unpost reason is required.";
    return http.message;
  }
  logger.error("posted_action_failed", {});
  return "Posted action failed. Try again.";
}
