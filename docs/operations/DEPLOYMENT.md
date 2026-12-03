# Deployment, integrations and operations — ReviewDesk

Status: **proposed runbook, not a record of an existing deployment**. No source repository, host, database, export storage or production URL exists yet. Runtime: one Next.js full-stack application with server-side seed/template/review modules and PostgreSQL. Exact commands and variable names below are proposed and must be pinned to the implementation at M1.

## Client-owned prerequisites

- One Node.js-supported host/managed Next.js environment with HTTPS, one PostgreSQL database and private reply/audit export storage if approved.
- Client operator supplies template variables per star rating/empty-variable behavior/template versions (RD-01), seed source/fixture ownership/synthetic labelling (RD-02), unanswered-first ordering/tie/filters/answered definition (RD-03), posted/unposted semantics/external reference/confirmation/audit (RD-04), reply edit/version limits/retention, representative fixtures and acceptance signatory.
- No Google connector, sentiment model, auto-posting or review-gating account is required. The client pays hosting/storage directly.

## Provider-specific readiness

There is no live outside provider. Before activation, verify the approved seed, deterministic unanswered-first ordering, star-rating template fill/edit and operator-confirmed posted/unposted mark with synthetic reviews. Confirm no Google publish, sentiment analysis or review gating occurs. Any future Google integration needs a new ADR, integration contract, provider approval and scope/price decision.

## Environment separation

Use separate synthetic development, staging and production locations, databases and export prefixes. Proposed configuration names (final names are implementation-defined and must appear in a redacted `.env.example`):

- `APP_ORIGIN`, `DATABASE_URL`, `SESSION_SECRET` — application origin, PostgreSQL and operator session.
- `SEED_REVIEW_PATH`, `SEED_REVIEW_COUNT`, `SEED_FIXTURE_LABEL` — approved review seed and labelling.
- `TEMPLATE_VERSION`, `STAR_RATING_VARIABLES`, `EMPTY_VARIABLE_POLICY` — deterministic template fill.
- `UNANSWERED_FIRST_RULE`, `REVIEW_TIE_BREAK`, `REVIEW_FILTERS`, `ANSWERED_DEFINITION` — queue behavior.
- `POSTED_SEMANTICS`, `EXTERNAL_REFERENCE_RULE`, `POSTED_CONFIRMATION_REQUIRED=true` — operator-confirmed external action.
- `REPLY_VERSION_LIMIT`, `REPLY_RETENTION_DAYS`, `AUDIT_RETENTION_DAYS`, `BACKUP_RETENTION_DAYS`, `LOG_LEVEL` — versioning, retention and sanitized logging.

Never commit real reviewer personal data, replies, credentials or session secrets. Use synthetic/client-approved reviews until production retention/access is approved.

## Proposed commands and deployment sequence

1. Pin Node.js and dependencies in the lockfile. Install with `npm ci`, run checks with `npm test` and build with `npm run build`.
2. Provision PostgreSQL and private export storage if used. Back up before migration, then apply the controlled migration (proposed `npx prisma migrate deploy`). Restrict network, database and storage access.
3. Deploy staging with `npm run start` behind HTTPS. Run F1–F4 smoke and failure cases: invalid seed, empty template variable, ordering/tie ambiguity, unconfirmed posted mark and unauthorized/failed export.
4. Verify unanswered-first ordering/ties/filters/answered definition, per-rating template variables, reply edit/version and operator-confirmed posted/unposted audit. Confirm no Google publish/sentiment/review-gating call and the posted mark is not represented as provider confirmation.
5. Deploy production only after client approval. Record version, migration, seed/template/reply versions and smoke result. Keep the previous release for rollback; schema rollback may require a forward fix or restore.

## Backups, retention and recovery ownership

The client operator/technical contact owns database/export backups and review/reply/audit retention. Proposed baseline until RD-05 closes: daily encrypted PostgreSQL and private-export backups with seven daily copies, stored separately from production credentials. Restore at least one isolated sample before M3 and after material schema changes. Seed/review/reply/posted/audit/export retention and deletion require written agreement. Recovery point/time and acceptable data loss are not sold as an SLA.

## Monitoring and cost control

Observe seed validation failures, template/ordering errors, unconfirmed posted attempts, reply/version conflicts, export failures, database health and backup age. Alert through one client-approved channel without review/reply payloads or secrets. No external per-review provider cost exists; hosting/storage spend remains under the client-approved cap.

## Minimal incident runbook

- **Incorrect template/reply/posted state:** pause reply/export, preserve seed/template/reply/audit evidence, obtain operator correction and identify affected reviews; never claim Google publication.
- **Review/reply exposure:** revoke affected sessions/exports, stop public sharing, preserve sanitized evidence and notify the operator under the approved response process.
- **Bad deploy/migration:** stop writes, compare version/migration, roll back only if schema-compatible; otherwise forward-fix or restore with approval.
- **Database/storage outage:** keep reviews unanswered/unexported, preserve retryable state and reconcile export IDs after recovery.

Support contact, production URL, actual commands, health path, observability destination and recovery test results are required at handover and currently **not supplied**.
