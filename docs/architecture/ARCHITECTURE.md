# Architecture — ReviewDesk

Status: proposed minimal design for the ₹28,000 bounded seeded pilot. No source code, migrations or runtime behavior is claimed to exist. Decision records are in `adr/`.

## Deployment shape and modules

**One Next.js full-stack application with server-side domain modules.** Modules: operator identity → approved review seed → deterministic unanswered-first ordering → star-rating template fill/edit → operator-confirmed posted/unposted mark → audit. Every mutation passes server-side validation and operator-scope authorization. No Google connector, sentiment model, auto-posting or review-gating module exists.

Data flow: approved seed fixture → reviews → deterministic ordering → rating template/version → operator reply edit → posted confirmation. All operations are synchronous and idempotent by seed/reply version. Posted is an operator assertion about an external action, not an app/API result.

## Conceptual data model and access

- `Review(id,businessId,seedReviewId,locationLabel,rating,authorLabel,text,reviewedAt,status)` — Operator read/import; Worker read; unique business + seed review ID.
- `ReplyTemplate(id,businessId,rating,version,body,variables,status,approvedBy)` — Operator read/write/approve; Worker read.
- `ReplyDraft(id,reviewId,templateId,templateVersion,text,editedBy,version,createdAt)` — Operator read/write; Worker create fill. Unique review + version.
- `PostedMark(id,replyDraftId,status,externalReference,postedAt,actor,reason,createdAt)` — Operator read/create/reverse; Worker read.
- `AuditEntry(actor,action,resource,timestamp,outcome)` — Operator read; service append.

All entities carry stable IDs, business scope and created/updated timestamps. Replies retain template/review versions. Posted marks are append-only. Exact constraints/retention are implemented after RD-01 to RD-05 close.

## State flow and invariants

`received → unanswered_or_answered → drafted → posted_or_unposted`

- Seed import creates `received`; duplicate seed IDs return the existing review.
- Ordering classifies `unanswered_or_answered` from the approved posted/answered state; it does not call Google.
- Template fill creates `drafted`; operator edits create a new reply version and preserve prior drafts.
- Operator confirmation: `drafted → posted_or_unposted` with `posted`; unpost reverses with reason and audit. Posted does not mean published by the app.
- Re-seeding the same review/list version is idempotent; a new seed version preserves prior reply/posted evidence.

Reject invalid transitions and stale versions. A failed save/mark leaves the prior state unchanged and visible for retry.

## Security and privacy model

- Single-operator scope. Every review, template, draft and posted-mark query checks operator ownership; anonymous access is denied.
- Use one maintained operator auth mechanism with secure sessions. Worker may order/fill but cannot mark posted or change templates.
- Validate seed schema, ratings, template variables, reply text and posted versions; parameterize database access. Escape rendered review/reply text.
- Record audit for seed import, template edits, reply edits, posted/unposted and denied attempts. Keep review/reply data out of logs/public URLs.
- Use synthetic/client-approved reviews until any later live integration is separately approved. Agree retention/backup and offboarding before real reviews.

## Product-specific safety / design decisions

- Seed data is labelled synthetic/client-approved, not live Google content.
- Unanswered-first ordering and ties are deterministic and versioned.
- Posted is an operator-confirmed external action with audit; the app never claims to publish.
- No auto-reply, sentiment model, review gating or Google API call occurs.

These decisions are recorded with Status, Context, Decision and Consequences in `adr/`.
