# Known limitations and open items — ReviewDesk (as built)

State at stage 72, 2026-12-05. ReviewDesk is a seeded-review reply pilot for one location and one operator. It has not been deployed, delivered or accepted, and nothing here is a statement that it is secure or compliant.

## Out of scope by design

- No Google API, connector or any runtime call to Google. No live review sync.
- No auto-posting or auto-reply. "Posted" means the operator confirmed they posted the reply outside the app (ADR-004); the app never publishes anything.
- No sentiment analysis or model API. Template fill is deterministic substitution.
- No review gating, multi-location scheduling, ranking guarantees, extra roles, public review submission, client portal, mobile app, multi-tenancy or data migration.
- No availability, response-time or recovery SLA, and no 24/7 support.
- No reply or audit export (G8 not approved), no browser upload of seeds (G3), no template editing UI (G7).

## Open decisions

| ID    | Status                                       | Owner                         |
| ----- | -------------------------------------------- | ----------------------------- |
| RD-01 | Approved assumption (delegated), not signed  | Client operator               |
| RD-02 | Approved assumption (delegated): synthetic fixture only | Client operator    |
| RD-03 | Approved assumption (delegated), not signed  | Client operator               |
| RD-04 | Resolved in ADR-004; client sign-off required | Client operator              |
| RD-05 | Approved assumption (delegated); retention days and acceptance signatory still needed | Client owner |
| RD-06 | **Open**: tax, revisions, warranty, support, cancellation, IP and licence terms | Studio lead and client owner |

Also open: M1, M2 and M3 owner approvals, the named acceptance signatory, branch protection and required checks on GitHub, and replacing every `@reviewdesk-owner-tbd` placeholder in `.github/CODEOWNERS`.

## Stages not run

From `ai-prompts/_state/PROGRESS.md`: 55 (test evidence register), 56 (accessibility and responsive checks, including the manual keyboard and 320 px pass), 57 (performance smoke), 60–63 (self-review, security review, independent review, supply-chain and licence audit), 70 (staging deployment), 71 (backup and restore runbook and drill) and 73 (release-gate audit). As a result:

- Every acceptance case in the progress ledger is still `NOT RUN`, because no run has been recorded in a test evidence register, even though the tests exist and pass locally.
- X-OPS1, X-OPS2 and X-OPS3 (staging smoke, restore drill, staging end-to-end check) have no evidence: there is no staging environment and no restore has been drilled.
- X-PERF1 (query plans, p95, web vitals) has not been measured.
- No independent or security review has been recorded beyond the stage-53 negative test matrix.

## Defects and contract gaps found by tests (not fixed)

Recorded at stage 54 with reproducers in `ai-prompts/_state/PROGRESS.md`; fixes go through `ai-prompts/90-bugfix.md`.

- **F-54-A**: two simultaneous "confirm posted" requests can both succeed and write two `posted` rows. `posted_mark` has no uniqueness constraint for an active mark. The fix needs a migration (human decision).
- **F-54-B**: two simultaneous unposts can write two `unposted` rows. Same cause as F-54-A.
- **F-54-C**: two simultaneous saves of the same reply version keep data correct (one new version) but the loser gets an unmapped database error (HTTP 500) instead of 409.
- **F-54-D**: two simultaneous first imports of the same seed version keep data correct but one caller gets an unmapped database error instead of an idempotent result.

## Tooling and environment issues found at stage 72

- **`npm run test:integration` fails when test files run in parallel.** All 26 integration files share one database; two runs on 2026-12-05 failed 101 and 117 of 187 tests with duplicate-key and cross-test row errors. The full suite passes with `npx vitest run --no-file-parallelism` (336 of 336). CI runs `npm run test:integration` without that flag, so CI is expected to fail until the script or config is changed (a protected-file change).
- **`npm run dev` fails on Node v22.23.5** with `--env-file-if-exists= is not allowed in NODE_OPTIONS`: `next dev` forwards the flag to a child process through `NODE_OPTIONS`. `npm run start` and the `db:*` scripts work. Workaround: `set -a; . .secrets/local.env; set +a; node node_modules/next/dist/bin/next dev`. Fixing the script is a protected-file change.
- **`npm run build` refuses `NODE_ENV=development`.** The local env file sets it; build with it unset or set to `production`.
- **Build-time call to Google Fonts.** `src/app/layout.tsx` uses `next/font/google`, so every build downloads fonts from Google. No runtime request reaches Google. The project rules list "any call to Google" as excluded; the owner decides whether to keep this or switch to locally stored font files (`next/font/local`).
- **Two lint warnings** (unused names) in `src/domain/seed/read.ts` and `test/integration/rd-f4.test.ts`.
- **Stale reference**: `src/domain/auth/can.ts` cites `internal-files/04-AUTH-SESSION-PERMISSIONS.md`, which does not exist.

## Operational limits

- Login throttling is held in process memory: it resets on restart and is not shared between instances. The pilot assumes one instance.
- There is no backup job in the repository; `scripts/backup-age-check.ts` only checks the newest file in `BACKUP_DIR`. Backups are the client host's responsibility.
- The CSP keeps `'unsafe-inline'` for scripts and styles; nonce-based tightening was deferred.
- Only synthetic data has been loaded. Before real reviews are loaded, the client confirms lawful basis and notice and the retention periods (`DATA-INVENTORY.md` §Counsel items).
- ReviewDesk's own source has no `LICENSE` file (RD-06).

## Planning documents not updated

`docs/handover/HANDOVER.md` and the other planning docs are protected and unchanged. Proposed updates to `HANDOVER.md` are in `ai-prompts/_state/PROPOSED-DOC-UPDATES.md` for the owner to apply.
