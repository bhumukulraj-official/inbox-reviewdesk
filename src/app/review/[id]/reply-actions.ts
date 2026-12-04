"use server";

// F3 server actions (prompt 22): fill the draft from the active template
// and save operator edits. The review id is request input and is
// re-authorised domain-side (operator scoping, 404 indistinguishability);
// same-origin is enforced like load-seed; replies are never logged —
// counts, statuses and codes only (G12). Result shapes are derived by the
// client with Awaited<ReturnType<…>> because "use server" files may only
// export async functions.
import { headers } from "next/headers";

import { assertSameOrigin } from "@/domain/auth/csrf";
import { AuthorizationError } from "@/domain/auth/guard";
import { getSessionActor } from "@/domain/auth/session";
import { createFillDraft, saveReplyEdit } from "@/domain/reply/draft";
import { StaleVersionError } from "@/domain/reply/assert-version";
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

export async function fillDraft(
  reviewId: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const logger = createLogger({
    requestId: resolveRequestId((await headers()).get("x-request-id")),
  });
  try {
    await guardOrigin();
    const actor = await getSessionActor();
    const result = await createFillDraft(getDb(), actor, reviewId);
    logger.info("draft_fill", { created: result.created });
    return { ok: true };
  } catch (error) {
    return { ok: false, message: await replyFailure(error, logger, "draft_fill_denied") };
  }
}

export async function saveReply(
  replyId: string,
  expectedVersion: number,
  text: string,
): Promise<{ ok: true; version: number } | { ok: false; message: string }> {
  const logger = createLogger({
    requestId: resolveRequestId((await headers()).get("x-request-id")),
  });
  try {
    await guardOrigin();
    const actor = await getSessionActor();
    const draft = await saveReplyEdit(getDb(), actor, replyId, expectedVersion, text);
    // No reply text — the version number only (G12).
    logger.info("reply_edit_saved", { version: draft.version });
    return { ok: true, version: draft.version };
  } catch (error) {
    return { ok: false, message: await replyFailure(error, logger, "reply_edit_denied") };
  }
}

// Typed failures map to operator-facing sentences; anything unexpected is
// one generic, retryable line. No review or reply text reaches the UI
// result or the log (G12).
async function replyFailure(
  error: unknown,
  logger: ReturnType<typeof createLogger>,
  eventName: string,
): Promise<string> {
  if (error instanceof StaleVersionError) {
    logger.warn("reply_edit_stale", {
      expected: error.expectedVersion,
      actual: error.actualVersion,
    });
    return "This draft changed since it loaded. Reload the reply and try again.";
  }
  if (error instanceof AuthorizationError) {
    logger.warn(eventName, { status: error.status });
    return error.message;
  }
  if (
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    "code" in error &&
    "message" in error
  ) {
    // HttpError (409 posted_lock / version_limit_reached, 404, 422) —
    // the messages are configuration sentences, never content.
    const http = error as { status: number; code: string };
    logger.warn(eventName, { status: http.status, code: http.code });
    if (http.status === 404) return "Reply not found.";
    if (http.status === 422) return "Fill not possible — no approved template for this rating.";
    return error instanceof Error ? error.message : "Reply could not be saved.";
  }
  logger.error("reply_action_failed", {});
  return "Reply action failed. Try again.";
}
