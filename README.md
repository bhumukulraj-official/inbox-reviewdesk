# ReviewDesk - Review Reply Templates

- Provisional development budget: **₹28,000** (bounded pilot MVP); within the ₹25,000–₹35,000 project range. Tax treatment is unconfirmed.
- Intended buyer: Restaurant Chain, Hotel, Clinic. This describes a target persona, not a verified customer.
- Build concept: Star-rating templates fill a review reply the operator edits and marks posted. Seeded reviews, no Google publish.
- Client preview: seeded screens cover the pilot. No model API and no live provider account.
- This pack narrows the original promise to an affordable pilot. Original stack suggestions are not mandatory architecture decisions.

## Read in order

1. [product/PILOT_SPEC.md](docs/product/PILOT_SPEC.md) — BRD, per-feature FRD behavior and owned open decisions.
2. [product/PRD.md](docs/product/PRD.md) — Users, pilot features, journey and success evidence.
3. [product/SCOPE.md](docs/product/SCOPE.md) — Included/excluded work, budget, milestones and change control.
4. [architecture/ARCHITECTURE.md](docs/architecture/ARCHITECTURE.md) and the ADR records in [architecture/](docs/architecture/) — Modules, data, state, security and accepted decisions.
5. [engineering/TESTING_STRATEGY.md](docs/engineering/TESTING_STRATEGY.md) — Pass/fail acceptance cases and release gate.
6. [operations/DEPLOYMENT.md](docs/operations/DEPLOYMENT.md) — Environment, integration onboarding, deployment, backups and incident response.
7. [handover/HANDOVER.md](docs/handover/HANDOVER.md) — Delivery evidence, ownership transfer and unresolved decisions.

## Developer commands

Added by prompt 12 (scaffold). The planning text above is unchanged.

| Command                                          | Purpose                                                              |
| ------------------------------------------------ | -------------------------------------------------------------------- |
| `npm ci`                                         | Install dependencies from the committed lockfile                     |
| `npm run dev`                                    | Dev server (auto-loads gitignored `.secrets/local.env` when present) |
| `npm run build` · `npm run start`                | Production build · serve                                             |
| `npm run lint` · `npm run typecheck`             | ESLint · `tsc --noEmit`                                              |
| `npm run format` · `npm run format:check`        | Prettier write · check                                               |
| `npm test`                                       | Unit + integration tests (Vitest)                                    |
| `npm run test:unit` · `npm run test:integration` | Single-level runs                                                    |
| `npm run db:migrate` · `npm run db:deploy`       | Prisma migrate dev · deploy (deploy = staging/production, human-run) |
| `npm run db:seed-test`                           | Apply migrations to the disposable `*_test` database                 |
| `npm run audit`                                  | `npm audit --audit-level=high`                                       |

Environment: see `.env.example` (fake values only). `DATABASE_URL` and `SESSION_SECRET` are required at startup; the app fails fast with a clear message. Local dev secrets live in `.secrets/local.env` (gitignored), never in a committed `.env`.

## CI guardrails — what still needs a human

The pipeline (`.github/workflows/ci.yml`) and `scripts/ci/*` guards are machine-enforced, but these items are human-only (prompt 13):

- **Host & CI service:** assumed GitHub + GitHub Actions (the repo origin). Confirm or replace.
- **Branch protection:** protect `main`, require the CI status checks and required reviewers in repo settings — cannot be done from code.
- **CODEOWNERS:** replace every `@reviewdesk-owner-tbd` placeholder with real handles.
- **Secret-scanner coverage:** the bundled pattern scanner (`scripts/ci/secret-scan.mjs`) is a guard-rail, not a certified scanner. A human confirms coverage or approves a dedicated scanner.
- **`protected-change` label / `Protected-change:` trailer:** only a human adds them; they exempt a change to protected files.
- **Runtime:** hosts must run Node 22 LTS or newer (Node 20 is EOL since April 2026).
- **CI database credentials** in the workflow are synthetic and CI-scoped; staging/production secrets live in the host secret store and are rotated at handover (prompt 70).

## Operational jobs

One-off scripts under `scripts/` — the app itself runs no scheduler, queue or worker (prompt 35; `02-STANDARDS.md §S5`). Each job is dry-run by default and needs `--apply` to mutate; overlapping runs are impossible (Postgres advisory lock; the second run exits with code 2 without doing work); logs carry the job name and counts only.

- `backup-age-check` — exits 0 when the newest file in `BACKUP_DIR` (default `backups/`) is newer than `BACKUP_RETENTION_DAYS` (default 7), 1 when stale or unreadable, 2 when skipped-because-locked.
- `retention-purge` — skeleton; logs "nothing to do" until prompt 39 fills in the purge. With `REPLY_RETENTION_DAYS`/`AUDIT_RETENTION_DAYS` at the default 0 it never deletes anything (RD-05).

Invocation (host cron or a manual run):

```sh
# cron, daily at 03:00 (example crontab entry):
0 3 * * * cd /srv/reviewdesk && node --env-file-if-exists=.secrets/prod.env scripts/backup-age-check.ts >> /var/log/reviewdesk/backup-age.log 2>&1

# manual dry run, then apply:
node --env-file-if-exists=.secrets/prod.env scripts/backup-age-check.ts
node --env-file-if-exists=.secrets/prod.env scripts/retention-purge.ts --apply
```
