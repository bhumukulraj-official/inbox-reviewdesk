# Pilot specification — ReviewDesk

Status: **Proposed for client confirmation**. Price: **₹28,000**. Buyer: local business / reputation manager. This file supplies the BRD, FRD-level behavior and open-decision register. `PRD.md` remains the feature source; `SCOPE.md` remains the commercial boundary.

## 1. Business requirements (BRD)

### Business need, payer and current workflow

Local businesses draft review replies in documents and lose track of which replies were actually posted. The buyer is one local-business operator; the buyer pays the studio **₹28,000** and pays hosting directly. Today the operator reads a seeded/exported review list, writes replies by star rating and manually marks items handled. The job is to show one seeded location's reviews unanswered-first, fill/edit a star-rating template and let the operator confirm a posted mark. The buyer can show a repeatable reply queue and an honest record of what was posted outside the app. Success means F1–F4 pass, ordering/ties are deterministic, template variables are correct and no Google publishing or auto-reply claim is made.

Current cost baseline to confirm before M1: reviews per week, reply/backlog minutes, current reputation-tool spend and externally posted reply volume. No numeric response-rate or reputation improvement is claimed.

### Constraints and assumptions

One operator, one seeded location, one review fixture, one template set and one production environment. No Google API, live review sync, auto-posting, sentiment model or review gating. The client supplies template variables per rating, seed source, ordering/ties, posted semantics and retention. “Posted” is an operator-confirmed external action, not an app/API result.

## 2. FRD-level behavior

### Roles and permissions

- **Operator:** the only human role. Loads the seed, reviews unanswered-first items, edits templates/replies and marks posted/unposted with confirmation.
- **Worker/service:** orders reviews and fills template variables; cannot publish, mark posted or change templates without operator action.
- **Anonymous/public:** no access to reviews, replies, templates or posted history.

### F1 — Open one seeded location's reviews

- **Actor:** Operator.
- **Input:** approved seed fixture with review ID, rating, author label, text, timestamp and optional reply/status.
- **Output:** `Review` list for one location with seed source label.
- **Validation:** fixture schema, rating range, bounded text/IDs and unique seed review IDs; source is labelled synthetic/client-approved, not live Google.
- **Empty state:** no reviews shows a true empty list and fixture instructions.
- **Error state:** invalid fixture leaves the prior list unchanged and shows a validation error.
- **Permission failure:** worker/anonymous cannot replace the seed or read another operator's reviews.

### F2 — Show unanswered-first list

- **Actor:** Worker orders; operator views/filters.
- **Input:** reviews, answered/posted status, rating/timestamp and RD-03 ordering/tie rule.
- **Output:** deterministic unanswered-first list with position and status.
- **Validation:** only approved statuses count as answered; ties use the approved rule; seed replay does not duplicate reviews.
- **Empty state:** no unanswered reviews shows a true empty queue and the full history view.
- **Error state:** invalid status/order input leaves the prior ordering unchanged and shows a retryable error.
- **Permission failure:** worker cannot mark answered/posted; anonymous/cross-operator list access is denied.

### F3 — Fill and edit star-rating template

- **Actor:** Operator requests/edits; worker fills.
- **Input:** review rating/variables and the approved template for that rating.
- **Output:** `ReplyDraft` with filled/edited text, template version and review ID.
- **Validation:** only approved variables (e.g. author label/business name) are substituted; empty variables follow RD-01; no sentiment/claim generation.
- **Empty state:** no template for the rating shows a configuration blocker and no draft.
- **Error state:** missing variable/template or stale review leaves no partial draft and shows a retryable error.
- **Permission failure:** worker cannot change templates or save operator edits; anonymous/cross-operator drafts are denied.

### F4 — Confirm posted mark

- **Actor:** Operator.
- **Input:** saved reply, posted confirmation, optional external reference/date and unpost reason.
- **Output:** `PostedMark` in `posted` or reversed to `unposted` with actor/timestamp/audit.
- **Validation:** only the operator can confirm; posted semantics follow RD-04; no Google/API call occurs.
- **Empty state:** no saved reply shows no posted action.
- **Error state:** stale reply/status leaves the prior mark unchanged and asks for refresh; the app never claims external publication.
- **Permission failure:** worker/anonymous cannot mark posted/unposted; cross-operator history is denied.

### State and action rules

`received → unanswered_or_answered → drafted → posted_or_unposted`

- Seed import creates `received`; duplicate seed IDs return the existing review.
- Ordering classifies `unanswered_or_answered` from the approved posted/answered state; it does not call Google.
- Template fill creates `drafted`; operator edits create a new reply version and preserve prior drafts.
- Operator confirmation: `drafted → posted_or_unposted` with `posted`; unpost reverses with reason and audit. Posted does not mean published by the app.
- Re-seeding the same review/list version is idempotent; a new seed version preserves prior reply/posted evidence.

## 3. Open decisions

| ID | Decision | Owner | Status | Due gate / build impact |
|---|---|---|---|---|
| RD-01 | Template variables per star rating, empty-variable behavior and template versions | Client operator | **Open — blocker** | M1; blocks F3 |
| RD-02 | Seed source, fixture ownership and synthetic/client-approved labelling | Client operator | **Open — blocker** | M1; blocks F1 |
| RD-03 | Unanswered-first ordering, tie rule, filters and answered definition | Client operator | **Open — blocker** | M1; blocks F2 |
| RD-04 | Posted/unposted semantics, external reference and confirmation/audit | Client operator | **Resolved for this pilot, client sign-off required** | Operator confirms external action; no Google publish |
| RD-05 | Reply edit/version limits, retention and representative fixtures/acceptance signatory | Client owner | **Open — blocker** | M2/M3; blocks acceptance |
| RD-06 | Tax treatment, revisions, warranty/support/cancellation/IP | Studio lead + Client owner | **Open — commercial gate** | Blocks quote/contract |

Unresolved templates, seed, ordering, posted-semantics and acceptance-owner items must be closed before a development prompt is treated as build-ready.
