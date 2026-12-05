// F4 posted-mark panel (prompt 23). Copy discipline (RD-04/ADR-004): the
// app never posts and never claims publication — every string says
// "marked as posted" / "marked as unposted", never "published" or "sent
// to Google". The confirm step is an explicit form (keyboard operable,
// §S4): the operator states they posted the reply outside the app, with
// optional external reference and posted date; the unpost step requires a
// reason. Current state is text; a stale action shows a refresh prompt.
"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";

import type { PostedState } from "@/domain/posted/marks";

import { confirmPosted, reversePosted } from "./posted-actions";

export function PostedPanel({
  state,
  draftVersion,
}: {
  state: PostedState;
  draftVersion: number | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  // Focus moves to the announced result after confirm/reverse/close (§S4).
  const resultRef = useRef<HTMLParagraphElement>(null);
  const [showConfirm, setShowConfirm] = useState(false);
  const [showUnpost, setShowUnpost] = useState(false);
  const [reference, setReference] = useState("");
  const [postedAt, setPostedAt] = useState("");
  const [reason, setReason] = useState("");

  // No saved reply → no posted action is shown (PILOT_SPEC F4 empty).
  if (state.latestDraftId === null || draftVersion === null) {
    return (
      <section className="posted" aria-label="Posted mark">
        <h2>Posted mark</h2>
        <p>Save a reply draft first — there is nothing to mark yet.</p>
      </section>
    );
  }

  const posted = state.latestMarkStatus === "posted";
  const history = [...state.history].reverse(); // oldest first

  function onConfirm(event: React.FormEvent) {
    event.preventDefault();
    startTransition(async () => {
      const result = await confirmPosted(state.latestDraftId as string, draftVersion as number, {
        confirmed: true,
        externalReference: reference.trim() === "" ? undefined : reference,
        postedAt: postedAt === "" ? undefined : postedAt,
      });
      if (result.ok) {
        setMessage({ kind: "ok", text: "Marked as posted." });
        setShowConfirm(false);
        setReference("");
        setPostedAt("");
        router.refresh();
      } else {
        setMessage({ kind: "err", text: result.message });
      }
      // Focus the announced result after confirm/reverse (§S4).
      requestAnimationFrame(() => resultRef.current?.focus());
    });
  }

  function onUnpost(event: React.FormEvent) {
    event.preventDefault();
    startTransition(async () => {
      const result = await reversePosted(
        state.latestDraftId as string,
        draftVersion as number,
        state.latestMarkId as string,
        reason,
      );
      if (result.ok) {
        setMessage({ kind: "ok", text: "Marked as unposted." });
        setShowUnpost(false);
        setReason("");
        router.refresh();
      } else {
        setMessage({ kind: "err", text: result.message });
      }
      requestAnimationFrame(() => resultRef.current?.focus());
    });
  }

  return (
    <section className="posted" aria-label="Posted mark">
      <h2>Posted mark</h2>
      {posted ? (
        <p>
          <strong>Current state:</strong> marked as posted
          {state.history.find((h) => h.id === state.latestMarkId)?.externalReference !==
            undefined &&
          state.history.find((h) => h.id === state.latestMarkId)?.externalReference !== null
            ? ` — reference ${state.history.find((h) => h.id === state.latestMarkId)?.externalReference}`
            : ""}
          . This record says the operator posted the reply outside the app; ReviewDesk did not post
          it and is not connected to Google.
        </p>
      ) : (
        <p>
          <strong>Current state:</strong>{" "}
          {state.latestMarkStatus === "unposted"
            ? "marked as unposted (a previous posted mark was reversed)."
            : "no posted mark yet."}
        </p>
      )}
      {history.length > 0 ? (
        <ul className="history" aria-label="Posted mark history">
          {history.map((row) => (
            <li key={row.id}>
              {row.status === "posted" ? "Marked as posted" : "Marked as unposted"} —{" "}
              {row.postedAt.toISOString()}
              {row.reason === null ? "" : ` — reason on file`}
            </li>
          ))}
        </ul>
      ) : null}
      {state.canMark && !posted ? (
        showConfirm ? (
          <form className="confirm-panel" onSubmit={onConfirm} aria-label="Confirm posted">
            <p>
              I confirm that I posted this reply outside the app myself. ReviewDesk records this as
              an operator-confirmed mark; it does not publish anything.
            </p>
            <div className="field">
              <label htmlFor="posted-reference">External reference (optional)</label>
              <input
                id="posted-reference"
                value={reference}
                onChange={(event) => setReference(event.target.value)}
                maxLength={200}
                disabled={pending}
              />
            </div>
            <div className="field">
              <label htmlFor="posted-date">Posted date (optional)</label>
              <input
                id="posted-date"
                type="date"
                value={postedAt}
                onChange={(event) => setPostedAt(event.target.value)}
                max={new Date().toISOString().slice(0, 10)}
                disabled={pending}
              />
            </div>
            <div className="btn-row">
              <button className="btn btn-primary" type="submit" disabled={pending}>
                {pending ? "Confirming…" : "Confirm posted"}
              </button>
              <button
                className="btn btn-secondary"
                type="button"
                onClick={() => setShowConfirm(false)}
                disabled={pending}
              >
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <button
            className="btn btn-primary"
            type="button"
            onClick={() => setShowConfirm(true)}
            disabled={pending}
          >
            Mark as posted
          </button>
        )
      ) : null}
      {state.canUnpost && posted ? (
        showUnpost ? (
          <form className="confirm-panel" onSubmit={onUnpost} aria-label="Reverse posted mark">
            <div className="field">
              <label htmlFor="unpost-reason">Reason for unposting (required)</label>
              <textarea
                id="unpost-reason"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                maxLength={500}
                rows={3}
                disabled={pending}
              />
            </div>
            <div className="btn-row">
              <button
                className="btn btn-primary"
                type="submit"
                disabled={pending || reason.trim().length === 0}
              >
                {pending ? "Reversing…" : "Reverse posted mark"}
              </button>
              <button
                className="btn btn-secondary"
                type="button"
                onClick={() => setShowUnpost(false)}
                disabled={pending}
              >
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <button
            className="btn btn-secondary"
            type="button"
            onClick={() => setShowUnpost(true)}
            disabled={pending}
          >
            Reverse posted mark
          </button>
        )
      ) : null}
      {!state.canMark && !state.canUnpost && posted ? (
        <p>Only an operator can mark posted or reverse a mark.</p>
      ) : null}
      {message !== null ? (
        message.kind === "err" ? (
          <p className="announce" role="alert" ref={resultRef} tabIndex={-1}>
            {message.text}
          </p>
        ) : (
          <p className="announce" role="status" ref={resultRef} tabIndex={-1}>
            {message.text}
          </p>
        )
      ) : null}
    </section>
  );
}
