# PLAN — ReviewDesk slices

Stage: prompt `11-plan.md` · Date: 2026-12-04 · Gate passed: all RD/G items carry approved assumptions in `_state/SPEC-LOCK.md`.

## 1. Slice list (ordered; each ends with format, lint, typecheck, tests, audit and a diff review — `02-STANDARDS.md §S9`)

### S0 — Tooling (prompts 12, 13) · data → logic → API → UI: none yet
- Files: `package.json`, lockfile, `tsconfig.json`, ESLint+Prettier config, `vitest.config.ts`, `playwright.config.ts`, `src/lib/env.ts` (schema-validated), `.env.example`, `.cursorignore`, `scripts/ci/*`, `.github/workflows/ci.yml`, `CODEOWNERS`, `AGENTS.md`, README "Developer commands" section.
- Harness: disposable `reviewdesk_test` PostgreSQL DB, injectable `Clock`/`IdGenerator`, outbound-HTTP block.
- Cases: X-NET1 (harness proof), env-validation proof. Done: `npm ci` + lint + typecheck + test + build green from clean checkout.

### S1 — Data + auth + cross-cutting foundations (prompts 14, 15, 16)
- Data: Prisma schema, migrations, synthetic fixture (ratings 1–5, equal timestamps, answered item, long unicode, markup text, second business for cross-operator tests).
- Logic: `src/domain/auth/can.ts` (pure matrix), `src/domain/audit/append.ts`, `src/domain/reply/assert-version.ts`, `src/domain/seed/upsert.ts` pattern.
- API: login/logout, `/health/live`, `/health/ready`, provisioning script `scripts/provision-operator.ts`.
- Cross-cutting: JSON logger with redaction, request-ID, error envelope, security headers, validation helper, pagination cap, Clock/IdGenerator.
- Cases: X-SEC1, X-SEC2, X-SEC3, X-AUD1 (denied attempts), X-ST2 (bounds, partial). Done: constraint tests pass; redaction test passes; migration reviewed.

### S2 — F1 seed import + review list (prompt 20) · golden example
- Data: `Review` reads/writes scoped by `businessId`. Logic: `src/domain/seed/` fixture parse → validate → idempotent upsert by `seedVersion`/`seedReviewId`.
- API/UI: operator-only seed load action; review list page with source label, empty state, validation-error state.
- Cases: RD-F1-P, RD-F1-F, X-ST3 (idempotent re-seed), X-AUD1 (seed import). Done: invalid fixture leaves prior list unchanged; no Google claim anywhere.

### S3 — F2 unanswered-first queue (prompt 21)
- Logic: `src/domain/ordering/` pure versioned rules (unanswered first → oldest `reviewedAt` → `seedReviewId` asc), answered definition, filter `unanswered|all`; status transition guard.
- API/UI: queue page + position/status; invalid input keeps prior ordering (422 + retryable).
- Cases: RD-F2-P, RD-F2-F, X-ST1 (transitions). Done: owner-approved tie rule implemented as code constant (G9).

### S4 — F3 template fill + reply edit (prompt 22)
- Logic: `src/domain/template/` fill (variables `authorLabel`, `businessName`; empty variable → reject, no draft), `src/domain/reply/` versioned drafts (unique review+version, `REPLY_VERSION_LIMIT`), G6 block edit-after-posted.
- API/UI: fill action, draft editor saving exact edited text with version; stale → 409.
- Cases: RD-F3-P, RD-F3-F, X-ST2 (variables/ties in fill). Done: no partial draft on failure; worker cannot save edits.

### S5 — F4 posted marks (prompt 23)
- Logic: `src/domain/posted/` confirm (actor, timestamp, optional external reference) + unpost (reason required), append-only; stale guard via `assertVersion`.
- API/UI: posted confirmation dialog (focus trap, Escape, live-region announce), posted history, unpost with reason. Copy never says "published".
- Cases: RD-F4-P, RD-F4-F, X-AUD1 (posted/unposted), X-NET1 (no request during confirm). Done: on-screen wording free of "published".

### S6 — Files, background, UI states, privacy (prompts 33, 35, 38, 39)
- Seed reader hardening (server-configured path, size caps before parse, no traversal); job runner (retention purge stub honoring RD-05 "no auto-deletion until approved", backup-age check); shared UI states + copy audit; `DATA-INVENTORY.md` + erasure one-off script (G11).
- Cases: X-RET1, X-A11Y1 (shared states), file-cap checks. Done: purge anonymises text, keeps skeletons.

### S7 — Test passes (prompts 50–57)
- 50 unit gap · 51 integration (real PostgreSQL) · 52 e2e journeys J1–J4 (embed case IDs) · 53 negative/security/privacy (**fresh chat**) · 54 concurrency/idempotency · 56 axe + keyboard evidence · 57 performance smoke (EXPLAIN indexes) · 55 evidence register.
- Cases: everything remaining, incl. X-PERF1, e2e coverage of RD-F*-P/F.
- Approved dev dependencies (owner, 2026-12-04, for prompt 50 only):
  `@vitest/coverage-v8@^5.1.2` (coverage report) and `fast-check`
  (property-based tests). Test tooling only; not shipped. fast-check is
  pinned to 3.23.2 — the version the existing property tests (prompt 21)
  were validated against: fc 4.x changed `fc.date()` to emit invalid
  dates by default, which breaks the pinned ordering property test that
  §S2 forbids editing. The tests already resolved 3.23.2 transitively
  (via Prisma's effect); pinning makes that resolution explicit.

### S8 — Review (prompts 60–63): self-review diff, security review, independent review (**fresh chat**), dependency/license audit → `_state/SECURITY-REVIEW.md`, `_state/INDEPENDENT-REVIEW.md`, `_state/DEPENDENCY-AUDIT.md`.

### S9 — Ship (prompts 70–73): local staging deploy + smoke (X-OPS1/3), backup/restore drill (X-OPS2), handover docs (`docs/as-built/*`), release-gate audit (signatory stays human).

## 2. Module map (domain vocabulary only)

```
src/domain/seed/       fixture schema, validate, idempotent upsert
src/domain/ordering/   versioned rules: unanswered-first, ties, filters
src/domain/template/   approved templates, pure fill, variable policy
src/domain/reply/      drafts, versions, assertVersion, edit-after-posted guard
src/domain/posted/     confirm/unpost, append-only marks
src/domain/audit/      appendAudit (typed: cannot receive review text)
src/domain/auth/       can() matrix, guards, session actor
src/lib/               env, clock, ids, logger+redaction, http envelope, pagination
src/app/               routes: /login, /queue, /review/[id], /history, /api/health/*
scripts/               provision-operator, retention purge, backup-age check, ci/ guards
```
Pure domain functions stay separate from route/action glue.

## 3. Dependency shortlist (nothing else may be added; versions verified at scaffold)

| Package | Purpose | Note |
|---|---|---|
| next, react, react-dom | framework | current stable, verify at scaffold |
| typescript, @types/node, @types/react | strict TS | verify at scaffold |
| prisma, @prisma/client | ORM + migrations | only ORM named in DEPLOYMENT.md; stable pair **7.10.1** (8.x is RC) |
| @prisma/adapter-pg | PostgreSQL driver adapter | **verified at scaffold:** Prisma 7 runtime throws "PrismaClient requires a driver adapter" without it; falls under the "PostgreSQL driver/ORM" shortlist line |
| zod | schema validation | env, fixtures, inputs |
| next-auth (Auth.js v5) | maintained auth library, credentials + JWT sessions | verify stable status at scaffold; fallback decision recorded if beta-only |
| @node-rs/argon2 (or argon2) | Argon2id password hashing | verify prebuilt availability |
| vitest | unit + integration runner | TS-native |
| @playwright/test | e2e (J1–J4) | |
| axe-core, @axe-core/playwright | a11y (X-A11Y1) | |
| fast-check | property-based (ordering/fill purity) | |
| prettier, eslint, eslint-config-next | format/lint | framework-recommended rules |
| tsx | run TS scripts (provision, purge) | |
| gitleaks-style scan | secret scan | local script under `scripts/ci/`, no extra dependency |

## 4. Risk and sequencing notes

- S0/S1 are gates for everything: harness (outbound block, test DB) must be green before features.
- F1 (S2) is the golden example — S3–S5 imitate its structure.
- G2 worker actor has no login; it is exercised through `can()` unit tests and injected actors in integration tests (S1, re-proven in 53).
- 53 and 62 require fresh chats — flagged; this build records that constraint rather than faking independence.
- RD-05 retention days unapproved → purge job ships **disabled by default** (S6).
- Budget ₹28,000: no extra services, no queue/cache/CMS/analytics (`12-scaffold.md` constraints).
- Prompt-10 rule "never close a decision alone" is honoured by marking every adoption APPROVED-ASSUMPTION (delegated) and logging it in PROGRESS.md; human gates (RD-06, signatory) stay open.