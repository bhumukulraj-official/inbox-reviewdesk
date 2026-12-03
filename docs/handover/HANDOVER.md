# Handover — ReviewDesk

**Handover checklist. No delivery, payment, source transfer or client acceptance has occurred.** Budget: ₹28,000 provisional, not proof of paid work.

## Deliverable register

| Item | Current status | Evidence required |
|---|---|---|
| Approved request/quote/agreement | Not supplied | Signed scope, price/tax, revisions, support and schedule |
| Source repository and license/IP terms | Not built / not agreed | Real repository/archive, version/commit, dependency notices |
| F1–F4 workflow | Not implemented | Sanitized demonstration and pass/fail evidence for seeded reviews, unanswered queue, template reply and posted mark |
| Live/staging application | Not deployed | HTTPS URL, operator access owner and smoke result |
| Database/schema and migrations | Proposed only | Migration files, export and tested isolated restore |
| Private reply/audit export | Not configured | Export sample, access policy and retention |
| Providers and credentials | Not configured | Client-owned hosting/storage billing and rotated secrets; no Google/sentiment/auto-posting provider |
| Operational transfer | Not performed | Commands, backup owner, monitoring and incident runbook |
| Final client acceptance | Not recorded | Named operator/owner signatory and approval date |

## Product-specific artifacts to verify

- One seeded location with stable review IDs, approved source and synthetic/client-approved labelling.
- Deterministic unanswered-first list with tie rule, filters and answered definition.
- Star-rating template variables, empty-variable behavior and template versions; reply edit/version limits.
- Operator-confirmed posted/unposted mark with external reference and audit; no Google publish or provider confirmation claim.
- Permission evidence: anonymous/worker/cross-operator users cannot access reviews, templates, replies or posted state.

## Open integration/compliance gates

- RD-01: template variables per star rating, empty-variable behavior and template versions — Client operator — **Open — blocker**.
- RD-02: seed source, fixture ownership and synthetic/client-approved labelling — Client operator — **Open — blocker**.
- RD-03: unanswered-first ordering, tie rule, filters and answered definition — Client operator — **Open — blocker**.
- RD-04: posted/unposted semantics, external reference and confirmation/audit — Client operator — **Resolved for this pilot, client sign-off required**.
- RD-05: reply edit/version limits, retention and representative fixtures/acceptance signatory — Client owner — **Open — blocker**.
- RD-06: tax, revisions, warranty/support/cancellation and IP terms — Studio lead + Client owner — **Open — commercial gate**.

## Source and access transfer procedure

Transfer the actual source, lockfile, proposed commands, redacted `.env.example`, migrations, seed/template/reply/posted rule versions, synthetic fixtures, reply/audit samples and known limitations. Invite the client to its own hosting/storage rather than emailing passwords. Rotate temporary secrets and remove developer access only after the client verifies seed, ordering, templates, posted mark and restore. Confirm seed/review/reply/posted/audit/export retention and deletion obligations.

## Acceptance evidence and publication

Retain sanitized F1–F4 pass/fail records, fixture IDs, seed/template/reply versions, hand-check results, environment and reviewer/timestamp in `../engineering/TESTING_STRATEGY.md`. Current truthful description: **proposed ReviewDesk seeded-review reply pilot for one location/operator**. Do not call it built, Google-published or delivered until real evidence and client acceptance exist. A public case study needs explicit consent, scrubbed reviews/replies, licensed assets and real links; publish a curated draft, not this private handover bundle.

## Required decisions before contract

Name the acceptance owner; confirm seed/template/ordering/posted/reply rules, retention, supported environment, exclusions and tax; agree warranty/support/revision count, final IP/license terms and payment release criteria. Document unresolved limitations before acceptance instead of treating unchecked tasks as delivered.
