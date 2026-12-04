// Review list (prompt 20; F1). Server component: the session actor scopes
// the read (never request input) and the source-label banner states the
// data is synthetic or client-approved — never live Google (RD-02). States
// per PILOT_SPEC §F1: loading (Suspense), empty with fixture instructions,
// error (announced; the previously loaded list is never replaced by a
// failed import), permission (no load action for non-operators). React
// escapes all review text on render; no dangerouslySetInnerHTML anywhere
// (02-STANDARDS.md §S1). 02-STANDARDS.md §S4: status is text, the list is
// semantic and reflows at 320 px.
import { Suspense } from "react";

import { getSessionActor } from "@/domain/auth/session";
import { listReviews, type ReviewListItem } from "@/domain/seed/list";
import { getDb } from "@/lib/db";

import { LoadSeedButton } from "./load-seed-button";

export const dynamic = "force-dynamic";

// G10: store UTC, display Asia/Kolkata.
const REVIEWED_FORMAT = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  dateStyle: "medium",
  timeStyle: "short",
});

const STATUS_LABEL: Record<string, string> = {
  received: "Received",
  answered: "Answered",
};

export default function Page() {
  return (
    <main>
      <h1>Reviews</h1>
      <Suspense fallback={<p>Loading reviews…</p>}>
        <ReviewList />
      </Suspense>
    </main>
  );
}

async function ReviewList() {
  const actor = await getSessionActor();
  const canLoadSeed = actor.kind === "operator";

  let items: ReviewListItem[] = [];
  let loadFailed = false;
  try {
    items = await listReviews(getDb(), actor);
  } catch {
    // Deny-by-default: anything unexpected shows the error state, never data.
    loadFailed = true;
  }

  const sourceLabel = items[0]?.sourceLabel ?? process.env.SEED_FIXTURE_LABEL ?? "synthetic";
  const locationLabel = items[0]?.locationLabel;

  return (
    <>
      <p>
        <strong>Data source: {sourceLabel}.</strong>
        {locationLabel === undefined ? null : ` ${locationLabel}.`} Synthetic or client-approved
        fixture data — never live Google reviews.
      </p>
      {canLoadSeed && <LoadSeedButton />}
      {loadFailed ? (
        <p role="alert">Reviews could not be loaded. Sign in again or contact the operator.</p>
      ) : items.length === 0 ? (
        <div>
          <p>No reviews loaded yet.</p>
          <p>
            An operator can load the approved seed fixture from the server-side path
            (SEED_REVIEW_PATH). The fixture is synthetic until the client approves one.
          </p>
        </div>
      ) : (
        <ol>
          {items.map((item) => (
            <li key={item.id}>
              <p>
                <strong>Rating: {item.rating} of 5</strong> · {item.seedReviewId}
              </p>
              <p>
                Author: {item.authorLabel} · Status: {STATUS_LABEL[item.status] ?? item.status} ·
                Reviewed: {REVIEWED_FORMAT.format(item.reviewedAt)}
              </p>
              <p>{item.text}</p>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
