# Data inventory — ReviewDesk (as built)

Copied from `_state/DATA-INVENTORY.md` (stage 39) and corrected against `prisma/schema.prisma` and `src/` at stage 72. Corrections are listed at the end. This is a technical inventory for the owner and counsel; it makes no legal conclusion. Review and reply text is treated as sensitive by nature (SPEC-LOCK G12: clinic buyers, health detail possible).

## Personal data items

| Item                    | Table.column                       | Purpose                                         | Visible to                      | Retention rule                                                                         | In logs? | In exports?        |
| ----------------------- | ---------------------------------- | ----------------------------------------------- | ------------------------------- | -------------------------------------------------------------------------------------- | -------- | ------------------ |
| Reviewer author label   | `review.authorLabel`               | Identify the reviewer on queue and detail pages | Operator; worker (matrix only)  | `erase-review` and `retention-purge` replace it with `[redacted]`                      | Never    | No export exists   |
| Review text             | `review.text`                      | The review the operator replies to              | Operator; worker (matrix only)  | Same as author label                                                                   | Never    | No export exists   |
| Review timestamp        | `review.reviewedAt`                | Queue ordering                                  | Operator; worker (matrix only)  | Kept with the row skeleton                                                             | Never    | No export exists   |
| Reply text (all versions) | `reply_draft.text`               | Drafted reply; every version kept               | Operator (edit); worker (read)  | Replaced with `[redacted]` by erasure or purge; version rows kept                      | Never    | No export exists   |
| Reply editor            | `reply_draft.editedBy`             | Attribute each version                          | Operator                        | Kept                                                                                   | Never    | No export exists   |
| External reference      | `posted_mark.externalReference`    | Operator's pointer to where the reply was posted | Operator                       | Set to null by erasure or purge (reviewed trigger path, G11)                           | Never    | No export exists   |
| Unpost reason           | `posted_mark.reason`               | Operator's reason for reversing a mark          | Operator                        | Kept. Free text: it can contain personal data if the operator types it                 | Never    | No export exists   |
| Mark actor              | `posted_mark.actor`                | Attribute the posted or unposted mark           | Operator                        | Kept                                                                                   | Never    | No export exists   |
| Audit actor             | `audit_entry.actor`                | Attribute the audited action                    | Operator                        | Kept; the purge never deletes audit rows (G11)                                         | Never    | No export exists   |
| Operator email          | `operator_account.email`           | Sign-in identity                                | Server session only             | Out of scope for erasure (single operator, G1)                                         | Never    | No export exists   |
| Operator password hash  | `operator_account.passwordHash`    | Sign-in credential (Argon2id)                   | Never read outside verification | Replaced by `provision-operator --rotate`                                              | Never    | No export exists   |
| Business name           | `business.name`                    | Label the pilot business                        | Operator                        | Kept (client-supplied)                                                                 | Never    | No export exists   |
| Session cookie          | browser (next-auth JWT)            | Sign-in session                                 | Operator's browser              | Session expiry; server-side sign-out                                                   | Never    | No export exists   |
| Login attempt key       | process memory (`rate-limit.ts`)   | Login throttling                                | Nobody (not persisted)          | Lost on process restart; entries age out after the 15-minute window                    | Never    | No export exists   |

## Processors

See `PROCESSORS.md`. In short: the client's host and its PostgreSQL database; an alert channel is not configured. No analytics, metrics vendor, error-reporting service or Google service receives data.

## Retention schedule (RD-05, approved assumption)

- `REPLY_RETENTION_DAYS` (default 0 = keep everything): reviews older than this by `reviewedAt`, and their replies and marks by `createdAt`, are anonymised by `scripts/retention-purge.ts --apply`. Text becomes `[redacted]`, external references become null, and row skeletons (IDs, versions, timestamps, marks) stay.
- `AUDIT_RETENTION_DAYS` (default 0): audit rows are never deleted by the purge. A value above 0 is reported by the job as needing a separately approved destruction path.
- `BACKUP_RETENTION_DAYS` (default 7): used by `scripts/backup-age-check.ts`. Erased data persists in backups until they expire. No backup job exists in this repository; backups are the client host's responsibility.
- Retention for real reviews is not agreed. No real review has been loaded.

## The reviewed path for append-only tables (G11)

`posted_mark` and `audit_entry` reject UPDATE and DELETE through database triggers. The purge and erasure transaction disables `posted_mark_no_update`, nulls expired references and re-enables the trigger in the same transaction, so a failed run rolls back the trigger state too (`src/domain/privacy/purge.ts`). Ordinary application code cannot take this path.

## Audit of purge and erasure

The audit table's action list is closed (`seed_import`, `template_edit`, `reply_edit`, `posted`, `unposted`, `denied`, `login_failed` in `src/domain/audit/append.ts`). Purge and erasure are recorded in the structured job log with counts only. Adding audit-table actions for them would change an existing test and is a human decision.

## Breach readiness

`src/domain/privacy/breach.ts` answers what happened, when, how many reviews and which fields from audit rows, without review text. The incident steps are in `docs/operations/DEPLOYMENT.md` §Minimal incident runbook. The backup and restore runbook (stage 71) has not been written.

## Counsel items (flagged, not answered)

1. Reviewer notice and consent sit with the client; the app collects nothing directly from reviewers.
2. Rights wording (access, erasure, rectification) for the client's reviewers.
3. Retention periods per data category before real reviews are loaded.
4. Breach reporting duty and timeline under the applicable law.
5. Whether a 7-day backup expiry meets the client's erasure commitments.

## Corrections made to the stage-39 draft

- Column names normalised to `table.column` (the draft mixed `replyDraft.editedBy` and `reply_draft.text` styles).
- Added `review.reviewedAt` (listed in `ai-prompts/02-STANDARDS.md §S3` but missing from the draft).
- Added the in-memory login-attempt key (IP address or submitted email), which the draft did not list.
- Marked `posted_mark.reason` as free text that can hold personal data.
- Stated that no backup job exists in the repository; only the age check does.
