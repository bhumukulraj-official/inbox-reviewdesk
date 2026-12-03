# ADR-004 — Deterministic ordering/templates and operator-confirmed posted state

- **Status:** Accepted
- **Context:** The app must not imply it published a reply to Google. Ordering and template fills must be deterministic, and external posting must be distinguishable from drafting.
- **Decision:** Order reviews using the approved unanswered-first and tie rules. Fill only approved rating-template variables and preserve operator edits. A posted mark requires explicit operator confirmation with optional external reference/date and is stored as an append-only assertion. Unpost requires a reason. No external API call occurs.
- **Consequences:** The queue and posted history are honest and testable. The client must close ordering/template/posted rules. Live Google publishing, review gating or automated replies require new scope and provider/policy review.
