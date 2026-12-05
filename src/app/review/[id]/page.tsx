// Review detail (prompt 22; F3). Server component: the actor comes from
// the session (never request input), the editor state is read scoped to
// the actor's business — another operator's review is indistinguishable
// from a missing one (404 → notFound()). The review id in the URL is the
// only request data and is re-authorised domain-side.
import Link from "next/link";
import { notFound } from "next/navigation";

import { requireCapability } from "@/domain/auth/guard";
import { getSessionActor } from "@/domain/auth/session";
import { readPostedState } from "@/domain/posted/marks";
import { readReplyEditorState } from "@/domain/reply/draft";
import { getDb } from "@/lib/db";

import { PostedPanel } from "./posted-panel";
import { ReplyEditor } from "./reply-editor";

export const dynamic = "force-dynamic";

export default async function ReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await getSessionActor();
  requireCapability(actor, "read_reviews");
  let state;
  let posted;
  try {
    state = await readReplyEditorState(getDb(), actor, id);
    posted = await readPostedState(getDb(), actor, id);
  } catch {
    // Denials and missing rows both surface as "not found" — no oracle
    // for other operators' review ids (X-SEC1).
    notFound();
  }
  return (
    <main id="content">
      <p className="back-link">
        <Link href="/">← Back to the queue</Link>
      </p>
      <header className="page-head">
        <h1>{state.review.seedReviewId}</h1>
        <p className="lede">Fill the approved template, edit the reply, then mark it posted.</p>
      </header>
      <div className="detail-layout">
        <ReplyEditor state={state} />
        <PostedPanel state={posted} draftVersion={state.latestDraft?.version ?? null} />
      </div>
    </main>
  );
}
