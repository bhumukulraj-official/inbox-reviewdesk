# Product requirements — ReviewDesk

Status: proposed for client confirmation. Budget envelope: ₹28,000. BRD, per-feature behavior and open decisions: `PILOT_SPEC.md`.

## Business need and payer

Local businesses draft review replies in documents and lose track of which replies were actually posted. The buyer is one local-business operator; the buyer pays the studio **₹28,000** and pays hosting directly. Today the operator reads a seeded/exported review list, writes replies by star rating and manually marks items handled. The job is to show one seeded location's reviews unanswered-first, fill/edit a star-rating template and let the operator confirm a posted mark. The buyer can show a repeatable reply queue and an honest record of what was posted outside the app.

## Users and intended result

- **Operator:** the only human role. Loads the seed, reviews unanswered-first items, edits templates/replies and marks posted/unposted with confirmation.
- **Worker/service:** orders reviews and fills template variables; cannot publish, mark posted or change templates.
- **Anonymous/public:** no access. See `PILOT_SPEC.md` for the permission matrix.

## Pilot functional requirements

1. **F1:** Open one seeded, client-approved location's reviews with stable IDs and source labelling.
2. **F2:** Show a deterministic unanswered-first list with approved answered status and tie rules.
3. **F3:** Fill and edit a versioned template for the review's star rating using only approved variables.
4. **F4:** Let the operator confirm a posted mark, optionally with external reference, and reverse it with audit. No Google publishing.

## Main user journey

The operator loads the approved seed and works the unanswered-first queue. The app fills the rating template, the operator edits the reply and saves it. After posting outside the app, the operator confirms the posted mark with an optional reference. Unposting is audited. The app never claims to publish to Google.

Domain lifecycle proposal: `received → unanswered_or_answered → drafted → posted_or_unposted`.

## Acceptance and success evidence

- Demonstrate F1–F4 using the pass/fail cases in `../engineering/TESTING_STRATEGY.md`; retain sanitized evidence in the handover checklist.
- Prove seed idempotency, unanswered-first ordering/ties, rating-template variables, exact reply edits and posted/unposted audit.
- Prove no Google/API request occurs and worker/anonymous cannot mark posted or access another operator's data.
- No live review sync, auto-posting, sentiment model, review gating or Google publishing claim. Agree numeric targets using the approved seed before acceptance.

## Dependencies and launch constraints

- The client supplies template variables per rating, seed source, ordering/ties, posted semantics and retention (`PILOT_SPEC.md` §3).
- One operator, one seeded location, one review fixture, one template set and one production environment.
- “Posted” is an operator-confirmed external action, not an app/API result. No Google API, live review sync or auto-posting.

## Non-functional baseline

Use HTTPS, server-side secrets, least-privileged operator access, input limits and audit trails for important writes. UI must expose empty/loading/error states, keyboard-accessible controls and mobile-readable review/reply screens. Baseline workload is one seeded location, not a reputation platform. Availability, response-time and recovery SLAs are not sold at this price.

## Decisions required before build

See `PILOT_SPEC.md` §3. RD-04 is resolved as operator-confirmed external posting, subject to client sign-off. RD-01 through RD-03 and RD-05 are unresolved build/acceptance blockers; RD-06 is a commercial gate.
