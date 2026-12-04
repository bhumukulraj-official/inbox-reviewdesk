// Review queue (prompts 20–21; F1+F2). Server component: the session
// actor scopes the read (never request input), the source-label banner
// states the data is synthetic or client-approved — never live Google
// (RD-02), and the list is the deterministic unanswered-first queue with
// text positions and status labels (RD-03, 02-STANDARDS.md §S4). States:
// loading (Suspense), empty (fixture instructions in `all`, queue-clear
// in `unanswered`), error (announced, with a retry link to the default
// view — a rejected read never changes stored data), permission (no load
// action for non-operators). React escapes all review text; no
// dangerouslySetInnerHTML anywhere (§S1). G10: store UTC, display
// Asia/Kolkata; the list reflows at 320 px as semantic HTML.
import Link from "next/link";
import { Suspense } from "react";

import { getSessionActor } from "@/domain/auth/session";
import { readQueue, type QueueItem } from "@/domain/ordering/queue";
import { getDb } from "@/lib/db";
import { HttpError } from "@/lib/errors";

import { LoadSeedButton } from "./load-seed-button";

export const dynamic = "force-dynamic";

// G10: store UTC, display Asia/Kolkata.
const REVIEWED_FORMAT = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  dateStyle: "medium",
  timeStyle: "short",
});

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ view?: string | string[] }>;
}) {
  const params = await searchParams;
  const view = Array.isArray(params.view)
    ? (params.view[0] ?? "unanswered")
    : (params.view ?? "unanswered");
  return (
    <main>
      <h1>Review queue</h1>
      <Suspense fallback={<p>Loading reviews…</p>}>
        <ReviewQueue view={view} />
      </Suspense>
    </main>
  );
}

async function ReviewQueue({ view }: { view: string }) {
  const actor = await getSessionActor();
  const canLoadSeed = actor.kind === "operator";

  let items: QueueItem[] = [];
  let errorMessage: string | null = null;
  try {
    items = await readQueue(getDb(), actor, view);
  } catch (error) {
    // A rejected view parameter or a denied read shows the error state;
    // stored data is never changed by a read.
    errorMessage =
      error instanceof HttpError && error.status === 400
        ? "That view is not available."
        : "The queue could not be loaded. Sign in again or contact the operator.";
  }

  const sourceLabel = items[0]?.sourceLabel ?? process.env.SEED_FIXTURE_LABEL ?? "synthetic";
  const locationLabel = items[0]?.locationLabel;
  const viewLinkStyle = { marginRight: 12 } as const;

  return (
    <>
      <p>
        <strong>Data source: {sourceLabel}.</strong>
        {locationLabel === undefined ? null : ` ${locationLabel}.`} Synthetic or client-approved
        fixture data — never live Google reviews.
      </p>
      <nav aria-label="Queue view">
        <Link
          href="/"
          aria-current={view === "unanswered" ? "page" : undefined}
          style={viewLinkStyle}
        >
          Unanswered
        </Link>
        <Link href="/?view=all" aria-current={view === "all" ? "page" : undefined}>
          All history
        </Link>
      </nav>
      {canLoadSeed && <LoadSeedButton />}
      {errorMessage !== null ? (
        <div>
          <p role="alert">{errorMessage}</p>
          <Link href="/">Back to the unanswered queue</Link>
        </div>
      ) : items.length === 0 ? (
        <div>
          {view === "all" ? (
            <>
              <p>No reviews loaded yet.</p>
              <p>
                An operator can load the approved seed fixture from the server-side path
                (SEED_REVIEW_PATH). The fixture is synthetic until the client approves one.
              </p>
            </>
          ) : (
            <>
              <p>No unanswered reviews.</p>
              <p>
                <Link href="/?view=all">View the full history</Link>
              </p>
            </>
          )}
        </div>
      ) : (
        <ol>
          {items.map((item) => (
            <li key={item.id}>
              <p>
                <strong>Position {item.position}</strong> · Rating: {item.rating} of 5 ·{" "}
                {item.seedReviewId}
              </p>
              <p>
                Author: {item.authorLabel} · Status: {item.statusLabel} · Reviewed:{" "}
                {REVIEWED_FORMAT.format(item.reviewedAt)}
              </p>
              <p>{item.text}</p>
              <Link href={`/review/${item.id}`}>Open reply</Link>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
