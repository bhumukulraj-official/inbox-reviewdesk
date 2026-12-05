# Proposed updates to `docs/handover/HANDOVER.md`

Stage 72, 2026-12-05. `HANDOVER.md` is a protected planning doc, so these are proposals only; the owner applies or rejects them. Each proposed status is backed by a file or command; anything that cannot be proven stays at its current status.

## §Deliverable register

| Item                                    | Current status        | Proposed status                                                                                                                            | Evidence                                                                                              |
| --------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| Approved request/quote/agreement        | Not supplied          | No change                                                                                                                                  | —                                                                                                     |
| Source repository and license/IP terms  | Not built / not agreed | **Repository exists; licence/IP terms not agreed (RD-06)**                                                                                | `github.com/bhumukulraj-official/inbox-reviewdesk`, branch `main`; dependency notices in `docs/as-built/DEPENDENCIES-AND-LICENSES.md`; no `LICENSE` file |
| F1–F4 workflow                          | Not implemented       | **Implemented and tested locally on synthetic data; not accepted**                                                                         | `src/domain/{seed,ordering,template,reply,posted}`; vitest 336/336 (`--no-file-parallelism`); e2e 9/9; `screenshots/`. Open race findings F-54-A to F-54-D |
| Live/staging application                | Not deployed          | No change                                                                                                                                  | Stage 70 not run                                                                                      |
| Database/schema and migrations          | Proposed only         | **Migrations exist and apply cleanly; export and restore not tested**                                                                      | `prisma/migrations/` (3, each with a rollback note); `npm run db:deploy`. Stage 71 not run            |
| Private reply/audit export              | Not configured        | **Not built (G8 not approved)**                                                                                                            | `ai-prompts/_state/SPEC-LOCK.md` §F item 6                                                            |
| Providers and credentials               | Not configured        | **No external provider in code; hosting not configured; secret list and rotation steps written**                                          | `docs/as-built/PROCESSORS.md`, `docs/as-built/SECRETS-AND-ROTATION.md`                                |
| Operational transfer                    | Not performed         | **Commands and scripts documented; transfer not performed**                                                                               | `docs/as-built/ARCHITECTURE.md` §Commands and §Operational scripts                                    |
| Final client acceptance                 | Not recorded          | No change                                                                                                                                  | —                                                                                                     |

## §Product-specific artifacts to verify

Proposed: add an "Evidence" pointer after each bullet.

- Seeded location, stable IDs, labelling → `fixtures/seed-reviews.synthetic.json`, `src/domain/seed/`, e2e J1.
- Unanswered-first ordering and tie rule → `src/domain/ordering/rules.ts` (`unanswered-first-v1`), property tests, e2e J1.
- Template variables, empty-variable behaviour, versions → `src/domain/template/fill.ts`, `src/domain/reply/draft.ts`, e2e J2.
- Posted and unposted mark with reference and audit → `src/domain/posted/marks.ts`, e2e J3; open race findings F-54-A and F-54-B.
- Permission evidence → `test/integration/denial-matrix.test.ts` (26 rows), e2e J4.

## §Open integration/compliance gates

Proposed wording changes (SPEC-LOCK §A):

- RD-01, RD-02, RD-03: "Open — blocker" → "Approved assumption (delegated), client sign-off required".
- RD-05: "Open — blocker" → "Approved assumption (delegated); retention days and acceptance signatory still required".
- RD-04, RD-06: no change.

## §Acceptance evidence and publication

Proposed: keep the truthful description, and replace "Do not call it built" with "Do not call it delivered, deployed, Google-published or accepted". Reason: the code is built (evidence above) but has no staging deployment, no restore drill and no client acceptance.

## Not proposed

- No change to §Source and access transfer procedure or §Required decisions before contract: both still apply as written.
