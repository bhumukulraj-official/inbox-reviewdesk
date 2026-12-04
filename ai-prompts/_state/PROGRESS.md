# PROGRESS — ReviewDesk build ledger

Build agents update this file at the end of every prompt. Statuses: `NOT STARTED`, `IN PROGRESS`, `DONE`, `BLOCKED`, `SKIPPED`. Case statuses: `NOT RUN`, `PASS`, `FAIL`. A case is `PASS` only with a recorded run in `_state/TEST-EVIDENCE.md`.

All paths in this file are relative to the `ai-prompts/` folder unless they start with `docs/`, `internal-files/` or a source path.

## Prompts

| Prompt | Stage | Status | Last commit / note |
|---|---|---|---|
| `10-discovery-spec-lock.md` | Start | DONE | `_state/SPEC-LOCK.md`; all RD/G defaults APPROVED-ASSUMPTION (delegated) |
| `11-plan.md` | Start | DONE | `_state/PLAN.md`; slices S0–S9, dependency shortlist named |
| `12-scaffold.md` | Start | DONE | Next 16.5.0 + TS 5.9.3 strict + Prisma 7.10.1 + Vitest 5 + Playwright config; env fail-fast proven; X-NET1 block proven; npm ci/lint/typecheck/test/audit/build green; `.npmrc` legacy-peer-deps recorded |
| `13-ci-guardrails.md` | Start | DONE | GitHub Actions (host assumed from origin; human to confirm), SHA-pinned checkout v7.0.1 + setup-node v7.2.0, postgres:17 service, 6 guard scripts with 14 fixture tests, CODEOWNERS, PR template, README human-guardrail list |
| `14-data-model.md` | Start | DONE | Prisma 7 schema (6 tables incl. `business` FK target), 2 migrations with rollback notes, DB rules (rating CHECK, unposted-reason CHECK, partial unique approved template, append-only triggers), synthetic fixtures, dev seed script (idempotent: 8 created → 8 unchanged), 16 integration constraint tests green |
| `15-auth-permissions.md` | Start | DONE | next-auth 4.24.15 credentials + JWT sessions, Argon2id, `can()` matrix + guard/`guardRoute` with denial audit, proxy.ts protection (anonymous → 307 /login), S4 login page, login rate limit (5/15min, XFF→email fallback), rotation + sessionVersion stamp, server-side signout, operator provisioning script + `operator_account` migration; 45 new tests (84 total), smoke-verified live |
| `16-cross-cutting-foundations.md` | Start | DONE | Structured JSON logger with redaction (X-SEC2), request-ID proxy stamping, one error envelope (400/401/403/404/409/422/429, no leaks), public `/health/live` + `/health/ready` (DB ping, opaque 503), security headers + same-origin CORS default, zod G5 validation helpers, pagination hard cap 100, `assertVersion` typed 409, idempotent seed upsert, closed-shape `appendAudit()` with full §S1 action list, injectable Clock/IdGenerator; 47 new tests (131 total green); no new deps |
| `20-feature-F1.md` | Build | NOT STARTED | |
| `21-feature-F2.md` | Build | NOT STARTED | |
| `22-feature-F3.md` | Build | NOT STARTED | |
| `23-feature-F4.md` | Build | NOT STARTED | |
| `33-files-and-storage.md` | Build | NOT STARTED | |
| `35-background-work.md` | Build | NOT STARTED | |
| `38-ui-states-and-a11y.md` | Build | NOT STARTED | |
| `39-privacy-consent-retention.md` | Build | NOT STARTED | |
| `50-unit-test-gap-pass.md` | Test | NOT STARTED | |
| `51-integration-tests.md` | Test | NOT STARTED | |
| `52-e2e-acceptance.md` | Test | NOT STARTED | |
| `53-negative-security-privacy-tests.md` | Test | NOT STARTED | |
| `54-concurrency-idempotency-resilience.md` | Test | NOT STARTED | |
| `55-test-evidence-register.md` | Test | NOT STARTED | |
| `56-accessibility-and-responsive-checks.md` | Test | NOT STARTED | |
| `57-performance-smoke.md` | Test | NOT STARTED | |
| `60-self-review-and-human-pass.md` | Review | NOT STARTED | run at the end of each stage |
| `61-security-review.md` | Review | NOT STARTED | |
| `62-independent-review.md` | Review | NOT STARTED | |
| `63-supply-chain-and-license-audit.md` | Review | NOT STARTED | |
| `70-deployment-staging.md` | Ship | NOT STARTED | |
| `71-backup-restore-runbook.md` | Ship | NOT STARTED | |
| `72-handover-docs.md` | Ship | NOT STARTED | |
| `73-release-gate-audit.md` | Ship | NOT STARTED | |
| `90-bugfix.md` | Utility | NOT STARTED | on demand |
| `91-change-request.md` | Utility | NOT STARTED | on demand |
| `92-resume-context.md` | Utility | NOT STARTED | on demand |
| `93-dependency-update.md` | Utility | NOT STARTED | on demand |

## Acceptance cases

Case IDs `RD-F1-P` … `RD-F4-F` come from `docs/engineering/TESTING_STRATEGY.md`. Case IDs starting `X-` are derived from the checks in that file's "Ordering, template and posted-state checks" and "Security and operational checks" sections and from the standards. `RD-` case IDs are not open-decision IDs (`RD-01` … `RD-06`); the case IDs always carry an `F` and a `P` or `F` suffix.

| Case ID | What it proves | Owning prompt(s) | Level | Status |
|---|---|---|---|---|
| RD-F1-P | Approved fixture loads one location's reviews once with source label and stable IDs | 20; 52 (J1) | integration, e2e | NOT RUN |
| RD-F1-F | Invalid fixture leaves prior list unchanged; worker, anonymous, cross-operator denied; no live Google claim | 20; 53; 52 (J4) | unit, integration, e2e | NOT RUN |
| RD-F2-P | Approved unanswered-first order, deterministic ties, correct answered status | 21; 52 (J1) | unit, integration, e2e | NOT RUN |
| RD-F2-F | Invalid status/order input keeps prior ordering; worker cannot mark; anonymous and cross-operator denied; no duplicate on replay | 21; 53 | unit, integration | NOT RUN |
| RD-F3-P | Correct template fills approved variables; exact edited reply saved with version | 22; 52 (J2) | unit, integration, e2e | NOT RUN |
| RD-F3-F | Missing template or variable creates no partial draft; worker cannot change templates or save edits; cross-operator denied | 22; 53 | unit, integration | NOT RUN |
| RD-F4-P | Operator confirms posted with actor, timestamp, optional reference; can reverse with reason and audit | 23; 52 (J3) | integration, e2e | NOT RUN |
| RD-F4-F | Stale reply/status leaves prior mark unchanged; worker, anonymous, cross-operator denied; no Google/API request | 23; 53; 54; 52 (J4) | unit, integration, e2e | NOT RUN |
| X-ST1 | Every legal and illegal state transition, including unpost, re-seed and reply edit | 21, 22, 23; 50 | unit | NOT RUN |
| X-ST2 | All ratings, missing and empty variables, equal timestamps and ratings, approved tie rule | 21, 22; 50 | unit | NOT RUN |
| X-ST3 | Re-seed of the same list version creates no duplicates; new seed version preserves reply and posted evidence | 20; 51; 54 | integration | NOT RUN |
| X-NET1 | No request to Google or any external host occurs | 12 (harness); 51; 52; 53 | integration, e2e | NOT RUN |
| X-SEC1 | Anonymous, worker and cross-operator cannot read or change reviews, templates, drafts, posted history; worker cannot mark posted | 15; 53 | unit, integration | NOT RUN |
| X-SEC2 | Review and reply data absent from logs and public URLs; seed labelling verified | 16; 53 | unit, integration | NOT RUN |
| X-SEC3 | Session, CSRF, login rate limit, headers behave as specified | 15, 16; 53 | integration | NOT RUN |
| X-AUD1 | Audit entries for seed import, reply edits, template edits (if allowed), posted, unposted and denied attempts, without review text | 20, 22, 23; 51; 53 | integration | NOT RUN |
| X-RET1 | Retention purge and erasure anonymise only the approved rows; skeleton evidence remains | 39 | integration | NOT RUN |
| X-OPS1 | Staging smoke of F1–F4 and failure cases recorded | 70 | manual/smoke on staging | NOT RUN |
| X-OPS2 | Backup restored into an isolated database and verified | 71 | manual drill | NOT RUN |
| X-OPS3 | One representative seed → order → template → reply → posted verification on staging | 70 | manual/smoke on staging | NOT RUN |
| X-A11Y1 | axe-core, keyboard-only, 320 px / 200% zoom on every key screen | 38, 56 | automated + manual | NOT RUN |
| X-PERF1 | Hot query plans use indexes; p95 and web vitals within defaults on pilot-sized data | 57 | measurement | NOT RUN |

## Decisions and deviations

- 2026-12-04 · Owner delegation: "You make sensible decisions, document them, and keep moving" (Arena chat). All RD-01…RD-05 defaults and G1…G12 in `_state/SPEC-LOCK.md` adopted as APPROVED-ASSUMPTION (delegated). Deviation from prompt-10 rule "never mark a decision closed on your own": decisions are not marked closed, only assumption-approved; human gates (RD-06, M1–M3 approvals, acceptance signatory, branch protection, secret rotation) remain open and flagged at handover. ADRs: `docs/architecture/adr/` ADR-001…004 unchanged.
- 2026-12-04 · Test database: disposable local PostgreSQL 17 database `reviewdesk_test` (separate from `reviewdesk_dev`); no container runtime in the sandbox. Per `12-scaffold.md` "container or separate `_test` database".
- 2026-12-04 · Auth library: Auth.js v5 is beta-only (next-auth@beta = 5.0.0-beta.32). Chose **next-auth 4.24.15** (stable `latest`, maintained 2026-07, peers: next ^16, react ^19) with App Router route handlers, Credentials provider, JWT sessions. Password hashing Argon2id via @node-rs/argon2 2.2.2 (prebuilt). Recorded per `02-STANDARDS.md §S2` (verify name/age/licence at scaffold).
- 2026-12-04 · Audit finding + fix (prompt 12): `npm audit` flagged 3 high (GHSA-7589-6fvf-x4pw, ReDoS in `effect` ≤3.22.0 via `@prisma/config`'s pinned `effect@3.20.0`). Fixed with package.json `overrides: { "effect": "3.22.6" }` (patched 3.x, same major as the pin); audit now 0 vulnerabilities. Suggested auto-fix (downgrade prisma→6.12.0) rejected as breaking; finding and fix recorded here per `02-STANDARDS.md §S2`.
- 2026-12-04 · Deviations: (1) local dev secrets live in gitignored `.secrets/local.env` loaded via `node --env-file-if-exists`, never in a real `.env`, per prompt-12 constraint; (2) `next.config.ts` scaffold defaults `cacheComponents`/`partialPrefetching` disabled — cookie-session auth (next-auth v4) and the pilot's simplicity do not need Cache Components; recorded as a scaffold decision; (3) npm 10.8.2 arborist bug (`edgesOut` null) required `--legacy-peer-deps` for one devDependency install; lockfile committed and `npm ci` re-verified.
- 2026-12-04 · Node 20 is EOL (2026-04) and vitest@5 peer-wants @types/node ≥22: toolchain moved to Node 22 LTS (v22.23.5, checksum-verified tarball), `@types/node` 22.20.7, `engines.node >=22.0.0`; `.npmrc` legacy-peer-deps removed once peers resolved. CI and hosts must run Node 22+.
- 2026-12-04 · Prompt-14 incident: hand-written migration `20261204011000_database_rules` first had a `CREATE TRIGGER` clause-order syntax error; Prisma recorded it failed and blocked retries. Fixed SQL, then resolved via disposable-database recreation (dev+test dropped/recreated, both redeployed clean: 4 triggers + 2 CHECKs each). Lesson recorded: on failed migrations prefer recreating disposable DBs over `migrate resolve` when env routing is ambiguous.
- 2026-12-04 · Prompt-15 auth implementation (delegated decisions): mechanism = next-auth 4.24.15 per the scaffold decision above (v5 beta-only). Login rate limit 5 attempts / 15-min sliding window keyed on the first X-Forwarded-For hop, else X-Real-IP, else the submitted email (in-memory per process — adequate for the single-instance pilot; note in DEPLOYMENT for prompt 70). Throttled logins return the same generic failure as a wrong password (no 429 oracle); unknown emails pay one dummy Argon2id verification (timing equalisation). CSRF: next-auth's own token covers /api/auth/*; `assertSameOrigin` (fail-closed on missing Origin) is the guard for the app's own cookie-authenticated mutations as they land (prompt 16+). Audit scoping: `audit_entry.business_id` is a NOT NULL FK, so anonymous denials and unknown-email login failures (no business to attach to) cannot write audit rows — they surface as 401/generic failure and belong to prompt 16's structured logger; `login_failed` rows are written for known accounts, `denied` rows by `guardRoute` for authenticated-forbidden attempts. Throttled attempts are not audited (rejected before any lookup). Session: JWT cookie rotated at every sign-in by the library plus an app-level `sessionVersion` stamp (`stampSession`) for future server-side revocation; signout is server-side via /api/auth/signout. Worker kind exists in the matrix but has no credential/network path (G2). NEXTAUTH_URL warning: production host config lands with prompt 70.
- 2026-12-04 · Prompt-15 Next 16 housekeeping: route protection lives in `src/proxy.ts` (Next 16 renamed the middleware convention; build warning eliminated; `withAuth` import unchanged). Next 16 auto-appends agent-rules/upgrade blocks to the protected `AGENTS.md` on every dev/build — disabled via `agentRules: false` + `experimental.agentUpgrade: false` in next.config.ts and reverted the appended block; `serverExternalPackages` added for @node-rs/argon2 + Prisma runtime. `test/unit/ci-guards.test.ts` picked up a prettier-only reflow left by fd1bb85 (no assertion change); `next-env.d.ts` is framework-regenerated (type paths moved to .next/dev/types).
- 2026-12-04 · Prompt-16 cross-cutting foundations (delegated decisions): (1) **Logger** — no vendor SDK (prompt forbids metrics/tracing/error SaaS that would receive review text); JSON lines to stdout via `src/lib/logger.ts`; redaction drops the keys `text/body/reply/authorLabel/externalReference/password/session/cookie/authorization` at any depth (case-insensitive) and masks env secret values (`SESSION_SECRET`, `DATABASE_URL`, `DATABASE_URL_TEST`) embedded in strings; `Error` objects log `{name, masked message}` only — never a stack. (2) **Request ID** — incoming `x-request-id` trusted only as `[A-Za-z0-9_-]{1,128}`, else replaced with a uuid; the proxy stamps its own responses (the anonymous redirect); static security headers come from `next.config.ts` and cover every response including proxied-through pages. (3) **Error envelope** — `{code, message, details?}` in `src/lib/errors.ts`; zod `details` carry path/code/message but never received values; unknown errors collapse to a generic 500; `guardRoute` now maps through it (prompt-15 bodies unchanged, pinned by test). (4) **Health** — `/health/live` + `/health/ready` replace prompt 15's `/api/health` placeholder in `PUBLIC_PATHS` (consolidated into `src/lib/http.ts`, pure + edge-safe for the proxy); ready pings the DB with a 2 s timeout and returns an opaque 503 (no connection string/driver text). (5) **CSP** keeps `'unsafe-inline'` for script/style because Next's runtime and the login form rely on them — nonce-based tightening is a later hardening step; HSTS is sent on all environments (browsers ignore it on localhost). (6) **Pagination cap** — no number is documented in the planning docs, so the conservative reading applies: hard cap 100, above-cap requests rejected (422-mappable) rather than truncated. (7) **G5 bounds** codified in `src/lib/validation.ts` mirroring the schema columns; zod is the schema library named by `_state/PLAN.md` — no new dependencies. (8) **Audit writer** — `AUDIT_ACTIONS` grown to the full §S1 list (seed_import, template_edit, reply_edit, posted, unposted, denied, login_failed); `AuditRow` is a closed shape (excess `text` property is a compile error, proven with `@ts-expect-error`); injectable `newId` defaults to the uuid generator. (9) **Clock/IdGenerator** — `systemClock`/`uuidIds` in production code, `fixedClock`/`counterIds` in tests; the one deliberate exception is `domain/auth/session-stamp.ts`, which keeps `randomUUID` directly because it mints a security token, not an entity ID. (10) **Seed upsert** — keyed by the `(businessId, seedReviewId)` unique constraint: same version = no-op (first write wins), new version refreshes seed-owned content only (status/reply/posted evidence preserved), P2002 race re-reads the winner.
