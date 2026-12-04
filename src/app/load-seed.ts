"use server";

// "Load seed" server action (prompt 20; F1; G3; hardened in prompt 33):
// the fixture is read from the configured server-side path
// (SEED_REVIEW_PATH) through the bounded seed reader — never from a
// request-supplied path and never uploaded from the browser. The action
// authorises through importSeed (operator-only), maps validation errors to
// a typed result for the UI, and logs counts only — never review text
// (G12). Same-origin is enforced explicitly on top of Next's built-in
// server-action origin check (prompt 15, fail-closed).
import { headers } from "next/headers";

import { assertSameOrigin } from "@/domain/auth/csrf";
import { AuthorizationError } from "@/domain/auth/guard";
import { getSessionActor } from "@/domain/auth/session";
import { SeedFixtureError, importSeed } from "@/domain/seed/import";
import { readSeedFile, SeedFileError } from "@/domain/seed/read";
import { getDb } from "@/lib/db";
import { resolveRequestId } from "@/lib/http";
import { createLogger } from "@/lib/logger";

// Deliberately not exported: a "use server" file may only export async
// functions, or the bundler stops treating it as an action module and
// pulls the server graph into the client chunk. Clients derive the result
// type with Awaited<ReturnType<typeof loadSeed>>.
type LoadSeedResult =
  | { ok: true; created: number; updated: number; unchanged: number }
  | { ok: false; errors: string[] };

// Anything unexpected (bad JSON, missing file, database) stays server-side;
// the UI gets one generic, retryable sentence.
const GENERIC_FAILURE = "Seed import failed. Check the server-side fixture and try again.";

export async function loadSeed(): Promise<LoadSeedResult> {
  const headerList = await headers();
  const requestId = resolveRequestId(headerList.get("x-request-id"));
  const logger = createLogger({ requestId });
  try {
    const origin = headerList.get("origin");
    const request = new Request("http://localhost/", {
      headers: origin === null ? {} : { origin },
    });
    assertSameOrigin(request, [process.env.APP_ORIGIN ?? "http://localhost:3000"]);

    const actor = await getSessionActor();
    const fixturePath = process.env.SEED_REVIEW_PATH ?? "fixtures/seed-reviews.synthetic.json";
    // The fixture path is server configuration (SEED_REVIEW_PATH), not
    // request input. The reader validates the path, rejects symlinks and
    // oversize files, and caps the read; turbopackIgnore keeps the tracer
    // from pulling the whole project into the server bundle.
    const text = readSeedFile(/* turbopackIgnore: true */ fixturePath, process.cwd());
    const raw: unknown = JSON.parse(text);
    const maxReviews = Number.parseInt(process.env.SEED_REVIEW_COUNT ?? "500", 10);

    const result = await importSeed(getDb(), actor, raw, { maxReviews });
    // Counts only — the audit table and these log lines never carry
    // review or reply text (G12; 02-STANDARDS.md §S1).
    logger.info("seed_import", {
      created: result.created,
      updated: result.updated,
      unchanged: result.unchanged,
      templatesCreated: result.templatesCreated,
      templatesRetired: result.templatesRetired,
    });
    return {
      ok: true,
      created: result.created,
      updated: result.updated,
      unchanged: result.unchanged,
    };
  } catch (error) {
    if (error instanceof SeedFixtureError) {
      logger.warn("seed_fixture_rejected", { errorCount: error.errors.length });
      return { ok: false, errors: error.errors };
    }
    if (error instanceof SeedFileError) {
      // The reader's error carries a code only — never a path or content.
      logger.warn("seed_file_rejected", { code: error.code });
      return { ok: false, errors: [GENERIC_FAILURE] };
    }
    if (error instanceof AuthorizationError) {
      logger.warn("seed_import_denied", { status: error.status });
      return { ok: false, errors: [error.message] };
    }
    logger.error("seed_import_failed", {});
    return { ok: false, errors: [GENERIC_FAILURE] };
  }
}
