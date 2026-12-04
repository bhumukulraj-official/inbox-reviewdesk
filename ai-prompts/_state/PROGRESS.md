# PROGRESS — ReviewDesk build ledger

Build agents update this file at the end of every prompt. Statuses: `NOT STARTED`, `IN PROGRESS`, `DONE`, `BLOCKED`, `SKIPPED`. Case statuses: `NOT RUN`, `PASS`, `FAIL`. A case is `PASS` only with a recorded run in `_state/TEST-EVIDENCE.md`.

All paths in this file are relative to the `ai-prompts/` folder unless they start with `docs/`, `internal-files/` or a source path.

## Prompts

| Prompt | Stage | Status | Last commit / note |
|---|---|---|---|
| `10-discovery-spec-lock.md` | Start | NOT STARTED | |
| `11-plan.md` | Start | NOT STARTED | |
| `12-scaffold.md` | Start | NOT STARTED | |
| `13-ci-guardrails.md` | Start | NOT STARTED | |
| `14-data-model.md` | Start | NOT STARTED | |
| `15-auth-permissions.md` | Start | NOT STARTED | |
| `16-cross-cutting-foundations.md` | Start | NOT STARTED | |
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

(Empty. Build agents add dated entries: decision or deviation, doc path, owner approval, ADR link if any.)
