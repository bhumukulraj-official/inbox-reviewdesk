# Data inventory — ReviewDesk (prompt 39; 02-STANDARDS.md §S3)

Draft for owner and counsel review. Every personal-data column in
`prisma/schema.prisma` is listed. Review text is treated as sensitive by
nature (G12: clinic buyers; health detail possible). Unknowns are marked
`OPEN`. No legal conclusions are made here.

## Personal data items

| Item                   | Table.column                    | Purpose                                              | Visible to                     | Retention rule                                                                                               | In logs?    | In exports?                  |
| ---------------------- | ------------------------------- | ---------------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------ | ----------- | ---------------------------- |
| Reviewer author label  | `review.authorLabel`            | Identify the reviewer on the queue/detail screens    | Operator, worker (in-app)      | Erasure anonymises (`erase-review`); retention purge replaces expired text with `[redacted]`                 | Never (§S1) | Never (export not built, G8) |
| Review text            | `review.text`                   | The review content the operator replies to           | Operator, worker (in-app)      | Same as author label                                                                                         | Never       | Never                        |
| Reply text             | `reply_draft.text`              | The drafted reply (all versions kept)                | Operator (edit), worker (read) | Same; versions kept as skeletons                                                                             | Never       | Never                        |
| Editor id              | `replyDraft.editedBy`           | Attribute the edit (audit)                           | Operator (audit view)          | Kept (not personal text)                                                                                     | Never       | Never                        |
| External reference     | `posted_mark.externalReference` | Operator's own pointer to where the reply was posted | Operator                       | Null on erasure/purge (reviewed path, G11)                                                                   | Never       | Never                        |
| Unpost reason          | `postedMark.reason`             | Operator's reason for reversing a mark               | Operator                       | Kept (operator-authored, not reviewer data)                                                                  | Never       | Never                        |
| Mark actor             | `postedMark.actor`              | Attribute the posted/unposted mark                   | Operator (audit)               | Kept                                                                                                         | Never       | Never                        |
| Audit actor            | `auditEntry.actor`              | Attribute the audited action                         | Operator (audit view)          | Kept — the purge never deletes audit rows (G11); `AUDIT_RETENTION_DAYS` > 0 needs a separately approved path | Never       | Never                        |
| Operator email         | `operatorAccount.email`         | Sign-in identity                                     | Operator only                  | Erasure of the account is out of scope (single operator, G1)                                                 | Never       | Never                        |
| Operator password hash | `operatorAccount.passwordHash`  | Sign-in credential                                   | — (never read)                 | Rotated at handover; never logged                                                                            | Never       | Never                        |
| Business name          | `business.name`                 | Label the pilot business                             | Operator                       | Kept (client-supplied)                                                                                       | Never       | Never                        |
| Session cookie         | (browser)                       | Sign-in session                                      | Operator browser               | Session expiry; revoked on incident                                                                          | Never       | Never                        |

## Processors

| Processor              | Role                       | Notes                                                                            |
| ---------------------- | -------------------------- | -------------------------------------------------------------------------------- |
| Client's host          | Runs the app + PostgreSQL  | Client-owned (DEPLOYMENT §Environment separation); hosting choice OPEN until M3  |
| Database host          | Stores all tables above    | Same host as the app in the pilot                                                |
| Approved alert channel | Backup-age / health alerts | **OPEN** — not configured; one client-approved channel, no review/reply payloads |
| (none else)            | —                          | No analytics, no metrics vendor, no error-reporting SaaS, no Google              |

## Retention schedule (RD-05 — APPROVED-ASSUMPTION, delegated)

- `REPLY_RETENTION_DAYS` (default 0 = keep): reviews past this age (by
  `reviewedAt`) and their replies/marks (by `createdAt`) are anonymised
  by `retention-purge` — text → `[redacted]`, external references
  nulled — skeletons (IDs, versions, timestamps, marks) kept.
- `AUDIT_RETENTION_DAYS` (default 0 = keep): **the purge never deletes
  audit rows** (G11 keeps the audit skeleton; the migration states the
  purge uses an anonymising path, "not DELETE"). A value > 0 is reported
  by the job as requiring a separately owner-approved destruction path.
- `BACKUP_RETENTION_DAYS` (default 7): client-owned daily encrypted
  PostgreSQL backups. **Erased data persists in backups until they
  expire** — documented for the owner (DEPLOYMENT §Backups).
- Seed/review/posted/export retention before real reviews: **OPEN** —
  agreement needed (DEPLOYMENT §Environment separation).

### The separately reviewed path (G11)

`posted_mark` and `audit_entry` are append-only: DB triggers reject
UPDATE/DELETE for ordinary code. The purge/erasure transaction temporarily
disables `posted_mark_no_update`, nulls the expired references and
re-enables it; DDL is transactional, so a failed run rolls the trigger
state back with it. The trigger definitions remain — ordinary code can
never do this, and the app role (`reviewdesk`) owns the table.

### Operational audit trail for purge/erasure

The audit table's action list is closed (02-STANDARDS.md §S1) and pinned
by the prompt-16 tests; it gains no retention/erasure actions. The
purge and erasure are therefore audited through the **structured job log**
(counts only: the runner's `job_summary`/`retention_dry_run` lines and the
`review_erased` event line) — never review or reply text. Adding audit
_table_ actions for these would require editing an existing test
(§S2: existing tests are add-only), so it is flagged for human review.

## Erasure vs append-only (G11 — adopted default)

- `erase-review` and `retention-purge` **anonymise** text fields and
  **keep** the row skeletons (IDs, versions, timestamps, mark and audit
  rows) — they never delete evidence rows through ordinary code.
- Erasure is operator-approved and one-off (§S5: scripts, not endpoints).

## Breach readiness

- `src/domain/privacy/breach.ts` answers, from audit + application logs:
  what happened, when, how many reviews, which data fields — with no
  review text (§S1 logging).
- Incident runbook (DEPLOYMENT §Minimal incident runbook): revoke
  sessions, stop exports, preserve sanitised evidence.

## Counsel items (flagged, not answered here)

1. Reviewer notice and consent toward reviewers sit with the client (the
   app collects nothing directly from reviewers).
2. Rights wording (access, erasure, rectification) for the client's
   reviewers.
3. Retention periods per data category before real reviews are used.
4. Breach reporting duty and timeline (DPDP or other applicable law).
5. Whether the client's backup expiry (7 days) satisfies its own
   erasure commitments.

## Exports

Export is **not built** (G8 never approved; see SPEC-LOCK decisions). If
approved later: private storage, signed URLs, per-environment prefix,
formula-injection protection, audit per export, no review text or
reviewer names in file names.
