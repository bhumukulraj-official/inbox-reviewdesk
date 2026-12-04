# SPEC-LOCK — ReviewDesk

Stage: prompt `10-discovery-spec-lock.md` · Date: 2026-12-04 · Author: build agent (Arena.ai Agent Mode)

**Decision authority.** The owner instructed (Arena chat, 2026-12-04): "You make sensible decisions, document them, and keep moving." Every `ASSUMPTION` below is therefore marked **APPROVED-ASSUMPTION (delegated)** instead of left open. Each adoption is also logged in `_state/PROGRESS.md` §Decisions and deviations. Nothing in this file is a legal conclusion (`02-STANDARDS.md §S3`).

## A. Open-decision ledger (RD-01 … RD-06)

| ID | Status | Owner | Blocks | Default adopted (source) | Dependent prompts |
|---|---|---|---|---|---|
| RD-01 | **APPROVED-ASSUMPTION (delegated)** | Client operator | F3 | Variables `authorLabel` and `businessName` only (`docs/product/SCOPE.md` §Included pilot F3); one approved template per rating 1–5; an empty variable **rejects the fill and creates no draft** (`docs/product/PILOT_SPEC.md` §F3 "no partial draft") | 22, 50, 52 |
| RD-02 | **APPROVED-ASSUMPTION (delegated)** | Client operator | F1 | Fixture is **synthetic** until the owner supplies an approved one; every review keeps its source label `synthetic` (`SEED_FIXTURE_LABEL`, `docs/operations/DEPLOYMENT.md` §Environment separation) | 14, 20 |
| RD-03 | **APPROVED-ASSUMPTION (delegated)** | Client operator | F2 | answered = fixture status `answered` **or** latest posted mark is `posted`; order: unanswered first, then oldest `reviewedAt`, then `seedReviewId` ascending; filters: `unanswered` / `all` only | 21, 50 |
| RD-04 | **Resolved (ADR-004), sign-off delegated** | Client operator | F4 | Posted = operator-confirmed external assertion; optional external reference; append-only; unpost needs a reason; no Google call (`docs/architecture/adr/ADR-004-posted-semantics.md`) | 23, 54 |
| RD-05 | **APPROVED-ASSUMPTION (delegated)** | Client owner | acceptance | `REPLY_VERSION_LIMIT` is a config constant (default 10); **no automatic deletion** until retention days are approved; acceptance signatory remains a human (`docs/handover/HANDOVER.md` §Required decisions) | 39, 72, 73 |
| RD-06 | Open (commercial) | Studio lead + Client owner | quote/contract | Does not block code (`docs/product/PILOT_SPEC.md` §3) | — |

## B. Gap ledger (G1 … G12) — defaults adopted

| ID | Gap | Adopted default (source / rationale) | Dependent prompts |
|---|---|---|---|
| G1 | Auth mechanism + operator provisioning | One maintained auth library with secure sessions (`ADR-003`); single operator account provisioned by a **one-off script**, no signup or password-reset UI | 12, 15 |
| G2 | Worker/service actor representation | In-process actor kind (`worker`) with read/order/fill capability set; **no worker credential or endpoint**; enforced via `can()` matrix + guard tests | 15, 21, 22, 53 |
| G3 | Seed loading channel | Operator-only server action reading `SEED_REVIEW_PATH`; **no browser upload** (`docs/operations/DEPLOYMENT.md` §Environment separation) | 20, 33 |
| G4 | Seed version field + newer-seed semantics | Fixture carries `seedVersion`; same version = no-op (idempotent); newer version upserts by `seedReviewId` and **never deletes** reviews or reply/posted evidence (`PILOT_SPEC.md` §State and action rules) | 14, 20, 54 |
| G5 | Field bounds | rating integer 1–5 (`CHECK` in DB); text/ID length caps enforced in the fixture schema (review text ≤ 4000 chars, authorLabel ≤ 200, IDs ≤ 120, businessName ≤ 200); `SEED_REVIEW_COUNT` cap default 500 | 14, 16, 20 |
| G6 | Editing a reply with an active posted mark | **Blocked until unposted** (protects append-only posted evidence, `ADR-004`) | 22, 23 |
| G7 | Template editing UI | **None**; templates change only through the approved fixture and are audited (`ARCHITECTURE.md` §Security and privacy model) | 14, 22 |
| G8 | Reply/audit export | **Not built** (`DEPLOYMENT.md` mentions it only "if approved"; no approval exists) | 33 |
| G9 | Ordering/tie/answered rules: env vs code | **Versioned code constants**; env selects a rule-version label only (`UNANSWERED_FIRST_RULE` etc. record the approved version string) | 16, 21 |
| G10 | Locale, timezone, browsers | English UI; Unicode-safe text handling; store UTC, display `Asia/Kolkata`; current mobile Chrome and Safari; targets ≥ 24×24 px, 320 px reflow (`02-STANDARDS.md §S4`) | 38, 56 |
| G11 | Erasure vs append-only marks/audit | Owner-approved one-off script anonymises review/reply text and **keeps audit rows without text**; marks/audit skeletons remain (`02-STANDARDS.md §S3` Rights) | 39 |
| G12 | Sensitive review text (clinic buyers) | Treat review/reply text as sensitive: never in logs, URLs, audit payloads or test names; synthetic fixtures only (`PILOT_SPEC.md` §F1; `02-STANDARDS.md §S3`) | 16, 20, 53 |

## C. Risk-flag confirmation (owner asked to confirm each — adopted per delegation)

PAYMENTS **NO** · LLM **NO** · EXTERNAL_FETCH **NO** · INBOUND_WEBHOOK **NO** · MINORS **NO** · REALTIME **NO** · EXTERNAL_API_EXPOSED **NO** · MULTI_TENANT **NO** (single business; every query still operator-scoped) · PERSONAL_DATA **YES** (author labels, review text) · SENSITIVE_DATA **YES** (G12 default adopted: clinic health detail possible) · FILE_UPLOAD **NO** (G3 default) · PDF_OR_DOCX_EXPORT **NO** (G8 default) · SCHEDULER **YES-minimal** (prompt 35 job runner: retention purge + backup-age check; host cron or a person runs it — open operational question, does not block build) · PUBLIC_UI **NO** apart from the login page.

## D. Data classification

| Field | Stored in | Visible to | Never in |
|---|---|---|---|
| `authorLabel` (reviewer) | `Review.authorLabel` (Postgres) | signed-in operator pages only | logs, URLs, audit rows, client bundle beyond own pages |
| review `text`, `reviewedAt` | `Review` | same | same |
| reply `text` + versions | `ReplyDraft` | same | same |
| `externalReference` | `PostedMark` | same | logs, audit payloads (reference value itself excluded per `02-STANDARDS.md §S1`) |
| operator identifier | `OperatorAccount` | server session only | logs |
| audit actor + timestamp | `AuditEntry` | operator (read) | review/reply text of any kind |

## E. Stack proposals (to confirm at scaffold; verified against the registry there)

TypeScript strict · Next.js (App Router, full-stack) · PostgreSQL · Prisma (only ORM named in `DEPLOYMENT.md`) · one maintained auth library with Argon2id password hashing · Vitest (unit + integration) · Playwright + axe-core (e2e/a11y) · fast-check (property-based) · Zod (schema validation) · Prettier + ESLint (`eslint-config-next`) · tsx (script runner). Versions looked up at scaffold time, never from memory (`02-STANDARDS.md §S2`).

## F. Owner questions — answered by delegation

1. **G1+G2 account and worker actor:** one-off provisioning script; worker is an in-process actor kind only. *(delegated)*
2. **RD-02+G3+G4 seed:** synthetic fixture; operator-only load from `SEED_REVIEW_PATH`; `seedVersion` semantics as in B/G4. *(delegated)*
3. **RD-03+G9 ordering:** answered definition and tie rule as in A/RD-03; versioned code constants. *(delegated)*
4. **RD-01+G7 templates:** `authorLabel`+`businessName` variables; empty variable rejects fill; no template editing UI. *(delegated)*
5. **RD-04+G6 posted:** ADR-004 as written; edit-after-posted blocked until unposted. *(delegated)*
6. **RD-05+G8+G11:** version cap constant 10; retention days not approved → no auto-deletion; export not built; erasure via one-off approved script. *(delegated)*
   - export not built, owner choice (prompt 33: G8 never approved in writing; no export code, route or storage dependency exists)
7. **Signatory/G10/G12/hosting:** signatory stays a human (open at M3); English UI, UTC storage, `Asia/Kolkata` display; review text sensitive; hosting is client-owned — local dev stack used here. *(delegated)*

## Remaining human gates (cannot be delegated away)

- RD-06 commercial terms; M1/M2/M3 owner approvals; named acceptance signatory (prompt 73).
- Retention days (RD-05) before any purge runs in a real environment.
- Secret rotation and branch protection at handover (`02-STANDARDS.md §S2`).