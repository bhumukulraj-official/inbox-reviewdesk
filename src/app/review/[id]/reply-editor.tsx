// F3 reply editor (prompt 22). The review text, the filled draft and the
// textarea are all React-rendered text nodes — no innerHTML anywhere
// (§S1); a <script> inside review or reply content must never execute.
// Operators edit (RD-05 cap enforced); workers see the read-only notice
// with no textarea (matrix: save_reply_edit is operator-only). 409s from
// stale versions or the posted lock are announced via role=alert.
"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";

import type { EditorState } from "@/domain/reply/draft";

import { fillDraft, saveReply } from "./reply-actions";

const textStyle = { width: "100%", minHeight: 96, marginTop: 8 } as const;

export function ReplyEditor({ state }: { state: EditorState }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  // Focus moves to the announced result after save/fill/stale (§S4:
  // focus management after state change).
  const resultRef = useRef<HTMLParagraphElement>(null);
  const draft = state.latestDraft;
  const [text, setText] = useState(draft?.text ?? "");
  // The version the textarea was loaded from: a concurrent save moves the
  // current version and this editor's next write is refused (409).
  const [baseVersion, setBaseVersion] = useState(draft?.version ?? 0);
  const postedLock = state.latestMarkStatus === "posted";

  function onFill() {
    startTransition(async () => {
      const result = await fillDraft(state.review.id);
      if (result.ok) {
        setMessage({ kind: "ok", text: "Draft filled from the approved template." });
        router.refresh();
      } else {
        setMessage({ kind: "err", text: result.message });
      }
      // Focus the announced result after the state change (§S4).
      requestAnimationFrame(() => resultRef.current?.focus());
    });
  }

  function onSave() {
    if (draft === null) return;
    startTransition(async () => {
      const result = await saveReply(draft.id, baseVersion, text);
      if (result.ok) {
        setBaseVersion(result.version);
        setMessage({ kind: "ok", text: `Reply saved as version ${result.version}.` });
        router.refresh();
      } else {
        setMessage({ kind: "err", text: result.message });
      }
      requestAnimationFrame(() => resultRef.current?.focus());
    });
  }

  return (
    <section aria-label="Reply editor">
      <h2>Reply</h2>
      <p>
        <strong>Data source:</strong> synthetic — never live Google reviews. Draft text is never
        sent anywhere: ReviewDesk is not connected to Google.
      </p>
      <section aria-label="Review">
        <h3>Review</h3>
        <p>
          {state.review.rating} of 5 · {state.review.authorLabel}
        </p>
        <p>{state.review.text}</p>
      </section>
      {draft === null ? (
        state.canFill ? (
          <button
            type="button"
            onClick={onFill}
            disabled={pending}
            style={{ minHeight: 24, minWidth: 24, padding: "8px 16px" }}
          >
            {pending ? "Filling…" : "Fill from template"}
          </button>
        ) : null
      ) : (
        <>
          <p>
            Version{" "}
            {baseVersion === draft.version ? draft.version : `edited (current v${draft.version})`} ·
            saved {draft.editedBy.slice(0, 8)}…
          </p>
          <textarea
            aria-label="Reply text"
            className="reply-text"
            value={text}
            onChange={(event) => setText(event.target.value)}
            disabled={pending || postedLock}
            rows={5}
            style={textStyle}
          />
          {state.canSave && !postedLock ? (
            <button
              type="button"
              onClick={onSave}
              disabled={pending || text.trim().length === 0}
              style={{ minHeight: 24, minWidth: 24, padding: "8px 16px" }}
            >
              {pending ? "Saving…" : "Save edit"}
            </button>
          ) : null}
        </>
      )}
      {!state.canSave && draft !== null ? (
        <p>Workers can fill the draft; only an operator can save edits.</p>
      ) : null}
      {postedLock ? (
        <p role="status">
          Marked as posted — editing is locked until the operator unposts this reply.
        </p>
      ) : null}
      {message !== null ? (
        message.kind === "err" ? (
          <p role="alert" ref={resultRef} tabIndex={-1}>
            {message.text}
          </p>
        ) : (
          <p role="status" ref={resultRef} tabIndex={-1}>
            {message.text}
          </p>
        )
      ) : null}
    </section>
  );
}
