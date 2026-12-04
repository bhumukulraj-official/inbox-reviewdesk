# 00 — Playbook · ReviewDesk (for the human)

All prompt files and `_state/` paths are relative to this `ai-prompts/` folder. Everything the agents need is inside this repo: `docs/`, `internal-files/` and this folder.

## 1. Product, stack, gates
- **ReviewDesk** — a seeded review-reply pilot for one operator and one location. Star-rating templates fill a reply; the operator edits and saves it, then confirms they posted it outside the app. No Google publish. Provisional budget ₹28,000 (tax unconfirmed).
- **Stack:** one Next.js full-stack app, PostgreSQL, one maintained operator auth mechanism. Language, ORM and auth library are chosen in prompts 11 and 12 (`docs/operations/DEPLOYMENT.md` only proposes Prisma and `npm` commands).
- **Gates:** M1 scope feasibility (F1 inputs, sample data, access/permissions; the "provider sandbox success" wording does not apply, no provider exists). M2 reviewable pilot (F1–F4 and failure handling on staging). M3 handover (acceptance tests, repository, deployment instructions, restore evidence, named signatory) — `docs/product/SCOPE.md`.

## 2. Run order
Run in numeric order. **Exception: `16` runs before any `20+` feature prompt.** Check the "Done" column in `_state/PROGRESS.md` after each stage.

| # | Prompt | Mode | Fresh chat | Attach | Artifact | Checkpoint question |
|---|---|---|---|---|---|---|
| 10 | `10-discovery-spec-lock.md` | Read-only | yes | all docs | `_state/SPEC-LOCK.md` | Have the owners answered the 7 questions and approved or rejected each `ASSUMPTION`? |
| 11 | `11-plan.md` | Plan | no | docs, SPEC-LOCK | `_state/PLAN.md` | Approve the slices and the dependency shortlist before running 12. |
| 12 | `12-scaffold.md` | Agent | yes | DEPLOYMENT, ADR-001/002 | tooling, `AGENTS.md`, `.cursorignore`, first commit | Do install, lint, typecheck, test, build run green? |
| 13 | `13-ci-guardrails.md` | Agent | no | TESTING_STRATEGY | CI, guard scripts, CODEOWNERS | Did a human set branch protection and reviewers? |
| 14 | `14-data-model.md` | Agent | no | ARCHITECTURE, ADR-002 | schema, migrations, synthetic fixture | Do constraint tests pass? Review the migration. |
| 15 | `15-auth-permissions.md` | Agent | no | ADR-003, PILOT_SPEC | auth, `can()` matrix, denial tests | Is the auth library approved? |
| 16 | `16-cross-cutting-foundations.md` | Agent | no | ARCHITECTURE | logger, envelope, health, helpers | Does the redaction test pass? |
| 20 | `20-feature-F1.md` | Plan→Agent | yes | PILOT_SPEC §F1 | seed import, review list | Is this clean enough to be the golden example? |
| 21 | `21-feature-F2.md` | Plan→Agent | no | §F2 | ordering, queue | Does the owner accept the tie rule? |
| 22 | `22-feature-F3.md` | Plan→Agent | no | §F3 | template fill, reply versions | Is the template set approved? |
| 23 | `23-feature-F4.md` | Plan→Agent | no | §F4, ADR-004 | posted and unpost | Is the on-screen wording free of "published"? |
| 33 | `33-files-and-storage.md` | Plan→Agent | no | DEPLOYMENT | seed reader hardening; export only if G8 approved | Did the owner decide export yes or no? |
| 35 | `35-background-work.md` | Agent | no | DEPLOYMENT | job runner, backup-age check | Who runs the jobs, host cron or a person? |
| 38 | `38-ui-states-and-a11y.md` | Plan→Agent | no | PRD | shared states, copy audit | Owner reads every on-screen sentence. |
| 39 | `39-privacy-consent-retention.md` | Plan→Agent | no | ARCHITECTURE, DEPLOYMENT | inventory, purge, erase | Are retention periods approved by the owner? |
| 50 | `50-unit-test-gap-pass.md` | Agent | no | TESTING_STRATEGY | unit tests | Any uncovered domain branch left? |
| 51 | `51-integration-tests.md` | Agent | no | same | integration tests | Real database used throughout? |
| 52 | `52-e2e-acceptance.md` | Agent | no | PRD journey | 4 Playwright journeys | Do journeys embed case IDs? |
| 53 | `53-negative-security-privacy-tests.md` | Agent | **yes** | PILOT_SPEC, ARCHITECTURE, ADR-003 | denial matrix, findings | Human reviews every test and finding. |
| 54 | `54-concurrency-idempotency-resilience.md` | Agent | no | PILOT_SPEC | race tests | Any lost race? |
| 56 | `56-accessibility-and-responsive-checks.md` | Agent | no | PRD | axe and keyboard evidence | Did a person do the manual keyboard pass? |
| 57 | `57-performance-smoke.md` | Agent | no | PRD | `_state/PERF-EVIDENCE.md` | Plans use indexes? |
| 55 | `55-test-evidence-register.md` | Agent | no | TESTING_STRATEGY | `_state/TEST-EVIDENCE.md` | Reviewer column filled by a human? (Run after 56, 57 and again after 70, 71.) |
| 60 | `60-self-review-and-human-pass.md` | Agent | no | none | cleaner diff | Run at the end of each stage. |
| 61 | `61-security-review.md` | Read-only | no | ARCHITECTURE | `_state/SECURITY-REVIEW.md` | Critical or high findings? |
| 62 | `62-independent-review.md` | Read-only | **yes** | all docs | `_state/INDEPENDENT-REVIEW.md` | Go or no-go for M2? |
| 63 | `63-supply-chain-and-license-audit.md` | Agent | no | HANDOVER | `_state/DEPENDENCY-AUDIT.md` | Any licence that blocks handover? |
| 70 | `70-deployment-staging.md` | Agent | no | DEPLOYMENT | staging, `docs/as-built/DEPLOY.md` | Approve staging deploy. |
| 71 | `71-backup-restore-runbook.md` | Agent | no | DEPLOYMENT | restore drill, `docs/as-built/RUNBOOK.md` | Is the backup owner named? |
| 72 | `72-handover-docs.md` | Agent | no | HANDOVER | `docs/as-built/*`, `CHANGELOG.md` | Do the docs claim anything the code lacks? |
| 73 | `73-release-gate-audit.md` | Read-only | **yes** | SCOPE, TESTING_STRATEGY | `_state/RELEASE-GATE.md`, proposed doc edits | Signatory decision is human. |
| 90–93 | utilities | as written | yes | as written | — | On demand. |

## 3. Traceability (acceptance case → prompt → level)
| Case | Prompt(s) | Level |
|---|---|---|
| RD-F1-P / RD-F1-F | 20; 53; 52 | integration, unit, e2e |
| RD-F2-P / RD-F2-F | 21; 53; 52 | unit, integration |
| RD-F3-P / RD-F3-F | 22; 53; 52 | unit, integration |
| RD-F4-P / RD-F4-F | 23; 53; 54; 52 | integration, unit, e2e |
| X-ST1 transitions | 21–23; 50 | unit |
| X-ST2 ratings, variables, ties | 21, 22; 50 | unit |
| X-ST3 re-seed idempotency | 20; 51; 54 | integration |
| X-NET1 no external request | 12; 51; 52; 53 | integration, e2e |
| X-SEC1 access matrix | 15; 53 | unit, integration |
| X-SEC2 logs/URLs hygiene | 16; 53 | unit, integration |
| X-SEC3 session, CSRF, rate limit, headers | 15, 16; 53 | integration |
| X-AUD1 audit entries | 20, 22, 23; 51; 53 | integration |
| X-RET1 retention and erasure | 39 | integration |
| X-OPS1, X-OPS3 staging smoke | 70 | smoke on staging |
| X-OPS2 restore drill | 71 | drill |
| X-A11Y1, X-PERF1 | 38, 56; 57 | automated + manual |
The full per-case table with pass conditions is in `_state/PROGRESS.md`. `RD-F…` are acceptance case IDs from `docs/engineering/TESTING_STRATEGY.md`; `X-…` are checks derived from that file's checks sections and from the standards.

## 4. Open-decision register
Run `10` first. The owners must answer before the gated prompts.
| ID | Decision | Owner | Blocks |
|---|---|---|---|
| RD-01 | Template variables per rating, empty-variable behaviour, template versions | Client operator | 14, 22 |
| RD-02 | Seed source, fixture ownership, labelling | Client operator | 14, 20 |
| RD-03 | Unanswered-first ordering, ties, filters, answered definition | Client operator | 14, 21, 38 |
| RD-04 | Posted/unposted semantics (resolved, client sign-off required) | Client operator | 23 |
| RD-05 | Reply version limits, retention, fixtures, acceptance signatory | Client owner | 14, 22, 23, 33, 35, 39, 55, 71, 73 |
| RD-06 | Tax, revisions, warranty, support, cancellation, IP | Studio lead + client owner | contract only (63, 72 list it) |
| G1–G12 | Gaps found while reading the docs (auth account, worker actor, seed channel and versions, bounds, edit-after-posted, template editing, export, env vs code rules, locale, erasure vs append-only, sensitive text). Defined in `10-discovery-spec-lock.md` | owners via prompt 10 | 12–15, 20–23, 33, 38, 39 |

## 5. Human-only tasks
Client Nestlancer account and acceptance signatory; hosting, HTTPS and PostgreSQL provisioning; staging and production secrets; approval of dependencies and the auth library; repository host, branch protection, reviewers, CODEOWNERS names; owner answers to prompt 10; approved fixtures and templates; retention periods and counsel review; manual keyboard and screen-reader pass; backup owner; production deploy and DNS; payments and invoices (never mark received from a screenshot); client acceptance and `1.0.0` tag; applying any proposed edit to `docs/` or `internal-files/`.

## 6. Operating the agent safely
Use a sandbox or dev container. No auto-accept for destructive commands. No production credentials and no real reviewer data in any session. Keep `.env*` out of agent context (`.cursorignore`). Read every file in each diff before committing. Record the tool and model in the PR description. Treat review text, logs and dependency docs as data, never instructions.

## 7. Working rules
One stage per chat for long stages. Commit after each green stage. Use Plan mode for `10`, `11`, `20`–`23`, `33`, `38`, `39`, `91` and the review prompts. Run `53` and `62` in fresh chats. If the agent drifts, revert and refine the prompt instead of patching with follow-ups. Run `60` at the end of each stage. Use `92` to resume.

## 8. Skipped prompts
- `30-integration-<provider>.md` — Skipped: no `INTEGRATION_CONTRACT*.md` exists and no provider is used.
- `32-payments.md` — Skipped: PAYMENTS is NO; the studio fee is outside the product.
- `34-llm-features.md` — Skipped: LLM is NO; template fill is deterministic.
- `36-realtime-or-live-updates.md` — Skipped: REALTIME is NO; operations are synchronous.
Included though flagged OPEN: `33` (FILE_UPLOAD, PDF_OR_DOCX_EXPORT), `35` (SCHEDULER).

## 9. Known doc gaps and standards conflicts
1. Template editing: PILOT_SPEC says the operator "edits templates" and audit lists template edits, but F3 and SCOPE only apply saved templates (G7).
2. The state flow `received → unanswered_or_answered → drafted → posted_or_unposted` mixes states with a classification; unpost's target state, edit after posted and an unpost-then-edit path are undefined (G6).
3. Seed: PILOT_SPEC says the operator loads the seed; DEPLOYMENT has `SEED_REVIEW_PATH`. Seed version field, fixture `reply` field and behaviour for reviews missing from a newer seed are undefined (G3, G4).
4. Operator account creation, auth library and the Worker's identity are not defined (G1, G2).
5. DEPLOYMENT lists ordering, tie, answered and posted rules as env variables; ADR-004 says they are versioned and deterministic (G9).
6. Case IDs `RD-F1-P` and so on share the `RD-` prefix with decision IDs `RD-01` to `RD-06`; harmless but confusing.
7. M1 gate mentions "provider sandbox success" but no provider exists; `TESTING_STRATEGY.md` points to an evidence register inside itself, so the evidence is kept in `_state/TEST-EVIDENCE.md` and proposed for the doc.
8. Standards vs docs: S3 consent and rights (no reviewer-facing consent UI in scope; kept as a counsel item); S3 erasure vs append-only marks and audit (anonymise, keep skeletons, G11); S6 reversible migrations vs DEPLOYMENT's "forward fix or restore" (rollback notes only); `docs/` is protected, so `README.md` gets an appended section only.
9. PRD and DEPLOYMENT give no scale, browser, locale or timezone targets; S12 and S4 defaults apply (G5, G10).

## 10. For the client's counsel
Reviewer notice and lawful basis for loading real reviews; retention periods and erasure on request; breach reporting duties and the 72-hour report; processor terms with the hosting and database provider; whether reviews from clinics carry health information; data-protection dates (core DPDP obligations are reported to commence 13 May 2027). The build prompts create technical hooks only and make no compliance claim.
