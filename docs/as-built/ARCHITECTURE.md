# As-built architecture — ReviewDesk

Status: describes the code at the commit that adds this file (stage 72). It records what exists, not what was planned. Planning intent stays in `docs/architecture/ARCHITECTURE.md` and the ADRs; differences are listed under "Deviations from the plan".

ReviewDesk is a seeded-review reply pilot for one location and one operator. It loads a synthetic review fixture, orders the reviews unanswered-first, fills a reply from an approved star-rating template, lets the operator edit and save it, and records an operator-confirmed "posted" mark. The app makes no request to Google or any other external service at runtime.

## Runtime

| Part              | As built                                                                                                       | Proof                                                                   |
| ----------------- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Application       | One Next.js 16.5.0 App Router app (Turbopack), React 19.3.1, TypeScript 5.9.3 strict                           | `package.json`, `tsconfig.json`                                         |
| Node.js           | 22 or newer (`engines.node >=22.0.0`); verified on v22.23.5                                                    | `package.json`                                                          |
| Database          | PostgreSQL (17 locally and in CI) through Prisma 7.10.1 with the `@prisma/adapter-pg` driver adapter           | `prisma/schema.prisma`, `.github/workflows/ci.yml`, `src/lib/db.ts`     |
| Prisma client     | Generated TypeScript client committed under `src/generated/prisma`                                             | `prisma/schema.prisma` generator `output`                               |
| Processes         | One stateless web process; no queue, worker, cache or scheduler. Operational jobs are one-off scripts         | `scripts/`, `src/domain/ops/runner.ts`                                  |
| Outbound requests | None at runtime besides the database. The e2e suite fails on any request leaving the app origin (X-NET1)       | `test/setup/outbound-block.ts`, `e2e/*.spec.ts`                         |
| Fonts             | `next/font/google` (Source Sans 3, Fraunces): downloaded at **build** time, served from the app origin at runtime | `src/app/layout.tsx`; CSP `font-src 'self'` in `next.config.ts`          |

## Routes

| Path                        | Access                     | Purpose                                                                     | File                                     |
| --------------------------- | -------------------------- | --------------------------------------------------------------------------- | ---------------------------------------- |
| `/login`                    | public                     | Operator sign-in form                                                       | `src/app/login/`                         |
| `/api/auth/[...nextauth]`   | public                     | next-auth credentials sign-in, session and sign-out                         | `src/app/api/auth/[...nextauth]/route.ts` |
| `/health/live`              | public                     | Liveness, no dependencies                                                   | `src/app/health/live/route.ts`           |
| `/health/ready`             | public                     | Readiness: database ping with a 2 s timeout, opaque 503 on failure          | `src/app/health/ready/route.ts`          |
| `/` (`?view=unanswered\|all`) | operator (worker in matrix) | Review queue, source-label banner, "Load seed" action                      | `src/app/page.tsx`, `src/app/load-seed.ts` |
| `/review/[id]`              | operator (worker in matrix) | Review detail: fill from template, edit and save, posted mark and unpost   | `src/app/review/[id]/`                   |

Every other path is redirected to `/login` for anonymous visitors by `src/proxy.ts` (public paths in `src/lib/http.ts` `PUBLIC_PATHS`). Mutations are server actions (`load-seed.ts`, `reply-actions.ts`, `posted-actions.ts`) guarded by the same-origin check in `src/domain/auth/csrf.ts`.

## Module map

| Module                  | Responsibility                                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `src/domain/seed/`      | Hardened fixture reader (path, symlink, 1 MiB cap), strict parser, transactional import, idempotent upsert, scoped list |
| `src/domain/ordering/`  | Pure unanswered-first rules (`unanswered-first-v1`) and the single-query queue read                                 |
| `src/domain/template/`  | Pure template fill; only `authorLabel` and `businessName` are substituted; empty variable rejects the fill          |
| `src/domain/reply/`     | Fill draft (idempotent v1), versioned edits with a 409 version guard, edit blocked while a posted mark is active    |
| `src/domain/posted/`    | Append-only posted and unposted marks, confirmation required, reason required to unpost, scoped history             |
| `src/domain/audit/`     | `appendAudit` with a closed row shape that cannot carry review or reply text                                       |
| `src/domain/auth/`      | Capability matrix `can()`, route guard with denial audit, next-auth options, Argon2id, login rate limit, CSRF      |
| `src/domain/privacy/`   | Retention purge, single-review erasure (anonymise, keep skeletons), breach queries                                  |
| `src/domain/ops/`       | One-off job runner: dry run by default, `--apply`, Postgres advisory lock, counts-only summary                     |
| `src/lib/`              | Env validation, clock, IDs, JSON logger with redaction, error envelope, health, HTTP helpers, pagination, validation |
| `src/components/`       | Shared loading, empty, error and permission state blocks; status badge                                              |

## Data model

Seven tables in `prisma/schema.prisma`: `business`, `operator_account`, `review`, `reply_template`, `reply_draft`, `posted_mark`, `audit_entry`. Every data table carries `businessId`; every query is scoped by the session's business. IDs are UUIDs; timestamps are `timestamptz`, displayed in `Asia/Kolkata`.

Database rules beyond the Prisma schema live in migrations, each with a rollback note in its header:

| Migration                         | Adds                                                                                          |
| --------------------------------- | --------------------------------------------------------------------------------------------- |
| `20261204010556_init`             | Tables, enums, foreign keys, unique `(businessId, seedReviewId)`, unique `(reviewId, version)`, queue index |
| `20261204011000_database_rules`   | Rating CHECK 1–5, unposted-needs-reason CHECK, one approved template per business and rating, append-only triggers on `posted_mark` and `audit_entry` |
| `20261204011135_operator_account` | `operator_account` table (one operator per business)                                          |

## Authentication and authorization

- next-auth 4.24.15, Credentials provider, JWT session cookie (`src/domain/auth/options.ts`). Passwords are Argon2id (`@node-rs/argon2`).
- One operator per business, created by `scripts/provision-operator.ts`; there is no signup or password-reset route.
- Login rate limit: 5 failures per 15-minute window, in memory per process (`src/domain/auth/rate-limit.ts`). A multi-instance deployment would not share this counter.
- Capability matrix (`src/domain/auth/can.ts`): operator has every action; worker may read reviews and templates and create fill drafts; anonymous has none. The worker has no credential or network entry point.

## Cross-cutting behaviour

- Startup validation of every environment variable with a fail-fast message that never echoes values (`src/lib/env.ts`).
- JSON log lines to stdout with request ID and key redaction (`src/lib/logger.ts`); review and reply text, passwords and secrets are dropped.
- One error envelope `{ code, message, details? }` for 400, 401, 403, 404, 409, 422, 429 and 500 (`src/lib/errors.ts`).
- Security headers on every response: CSP without `unsafe-eval`, HSTS, `nosniff`, `no-referrer`, `X-Frame-Options: DENY` (`next.config.ts`). Because the CSP blocks `eval`, `next dev` shows a React debugging warning; the production build is unaffected.

## Rule versions

The behaviour rules are versioned code constants; environment variables only record the approved version labels (SPEC-LOCK G9). Defaults in `src/lib/env.ts`: `UNANSWERED_FIRST_RULE=unanswered-first-v1`, `REVIEW_TIE_BREAK=oldest-reviewedat-then-seedid-v1`, `ANSWERED_DEFINITION=fixture-answered-or-posted-v1`, `POSTED_SEMANTICS=operator-confirmed-v1`, `EXTERNAL_REFERENCE_RULE=optional-text-v1`, `TEMPLATE_VERSION=1`, `REPLY_VERSION_LIMIT=10`.

Synthetic fixtures: `fixtures/seed-reviews.synthetic.json` (seed version 1, 8 reviews, 5 templates) and `fixtures/second-business.synthetic.json` (1 review, used by cross-operator tests).

## Operational scripts

| Script                          | Purpose                                                                 | Mutates                |
| ------------------------------- | ----------------------------------------------------------------------- | ---------------------- |
| `scripts/provision-operator.ts` | Create the operator account; `--rotate` replaces the password           | yes                    |
| `scripts/seed-dev.ts`           | Idempotent synthetic seed for a dev database (`npm run db:seed:dev`)    | yes                    |
| `scripts/reset-dev-db.ts`       | Truncate the five data tables and reseed before e2e; refuses `*_test`   | yes                    |
| `scripts/backup-age-check.ts`   | Exit 0 fresh, 1 stale or unreadable, 2 locked                           | no                     |
| `scripts/retention-purge.ts`    | Anonymise rows older than the retention days                            | only with `--apply`    |
| `scripts/erase-review.ts`       | Anonymise one review and its replies                                    | only with `--apply`    |
| `scripts/test-db.ts`            | Apply migrations to the disposable `*_test` database                    | test DB only           |
| `scripts/ci/*.mjs`              | CI guards: commit subjects, invisible characters, test integrity, protected files, planning docs, secret scan | no |

## Commands

Each command below was run on 2026-12-05 against this tree (Node v22.23.5, local PostgreSQL 17).

| Command                                         | Result on 2026-12-05                                                                                              |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `npm ci`                                        | Installs from the committed lockfile                                                                              |
| `npm run format:check`                          | Pass                                                                                                              |
| `npm run lint`                                  | Pass, 0 errors, 2 warnings (unused names in `src/domain/seed/read.ts` and `test/integration/rd-f4.test.ts`)        |
| `npm run typecheck`                             | Pass                                                                                                              |
| `npm run test:unit`                             | 149 tests in 23 files pass                                                                                        |
| `npx vitest run --no-file-parallelism`          | 336 tests in 49 files pass (unit and integration)                                                                 |
| `npm run test:integration`                      | **Fails intermittently** (101–117 of 187 failed in two runs): files run in parallel against one shared test database. See `LIMITATIONS.md` |
| `npm run build`                                 | Pass when `NODE_ENV` is unset or `production` in the shell                                                         |
| `npm run start`                                 | Serves the production build; `/health/live` returns 200                                                           |
| `npm run dev`                                   | **Fails on Node v22.23.5**: `--env-file-if-exists= is not allowed in NODE_OPTIONS`. Workaround in `LIMITATIONS.md` |
| `npm run db:deploy`                             | Applies the three migrations ("No pending migrations" on an up-to-date database)                                   |
| `npm run db:seed:dev`                           | Idempotent: `created=0 updated=0 unchanged=8` on an already-seeded database                                       |
| `npx tsx scripts/reset-dev-db.ts` then `npm run test:e2e` | 9 of 9 Playwright tests pass against `npm run start` (J1–J5 journeys and two axe scans); needs `SMOKE_PASSWORD` |
| `npm run audit`                                 | 0 vulnerabilities                                                                                                 |

## Deviations from the plan

| Planned (`_state/PLAN.md`, `docs/architecture/`)  | As built                                                     | Recorded in                         |
| -------------------------------------------------- | ------------------------------------------------------------ | ----------------------------------- |
| Auth.js v5                                         | next-auth 4.24.15 (v5 was beta-only)                         | `ai-prompts/_state/PROGRESS.md`     |
| Routes `/queue`, `/history`, `/api/health/*`       | `/` with `?view=unanswered\|all`; `/health/live`, `/health/ready` | `src/app/`                          |
| Private reply and audit export                     | Not built (G8 never approved)                                | `ai-prompts/_state/SPEC-LOCK.md`    |
| Browser seed upload                                | Not built; the server reads `SEED_REVIEW_PATH` (G3)          | `ai-prompts/_state/SPEC-LOCK.md`    |
| Template editing UI                                | Not built; templates change only through the fixture (G7)    | `ai-prompts/_state/SPEC-LOCK.md`    |
| `middleware.ts`                                    | `src/proxy.ts` (Next 16 rename)                              | `ai-prompts/_state/PROGRESS.md`     |

No new ADR was written for these: each is an adopted SPEC-LOCK default or a library-version choice, recorded in the progress ledger. Whether they need formal ADRs is an open item in `LIMITATIONS.md`.
