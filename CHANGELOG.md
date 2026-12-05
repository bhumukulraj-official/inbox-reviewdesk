# Changelog

All notable changes to ReviewDesk are documented in this file.

The format is based on [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning 2.0.0](https://semver.org/spec/v2.0.0.html). Versions stay `0.x` until the named signatory accepts the pilot at M3; `1.0.0` is a human decision. `package.json` carries `0.1.0`; no version has been tagged or released.

## [Unreleased]

### Added

- Handover pack under `docs/as-built/`: as-built architecture and commands, data inventory, processors, dependencies and licences, environment variables and secret rotation, known limitations and open items. Proposed `HANDOVER.md` updates in `ai-prompts/_state/PROPOSED-DOC-UPDATES.md`.
- Screenshots of the running app with synthetic data in `screenshots/`.
- Visual restyle of the login, queue and review screens: app header with skip link, card-based queue rows, two-column review page, shared button and state styles. Fonts via `next/font/google`, self-hosted at runtime.
- Deterministic concurrency, idempotency and forced-failure tests; four race findings recorded (F-54-A to F-54-D).
- Negative security and privacy test matrix: anonymous, worker and cross-operator denials, payload hygiene, log capture, hostile content.
- Playwright journeys J1–J5 and axe scans against the production build, with a guard that fails on any request leaving the app origin.
- Unit and integration gap passes, coverage reporting and property-based tests.
- Data inventory, retention purge, single-review erasure and breach queries.
- Shared loading, empty, error and permission states; focus management and copy pass.
- One-off job runner with dry run, advisory lock, backup-age check and retention purge.
- Hardened seed-file reader (path, symlink and size checks).
- F4: operator-confirmed posted marks with reversal, append-only history and audit.
- F3: template fill for star ratings 1–5 and versioned reply editing with a 409 version guard.
- F2: unanswered-first review queue with versioned ordering rules.
- F1: synthetic seed import with idempotent upsert and a labelled review list.
- Cross-cutting foundations: validated environment, JSON logs with redaction, error envelope, health endpoints, security headers.
- Operator authentication (next-auth credentials, Argon2id, rate limit, CSRF guard) and a deny-by-default capability matrix.
- Prisma 7 schema with database rules (rating and reason checks, append-only triggers) and three migrations.
- GitHub Actions pipeline and repository guard scripts.
- Next.js 16 scaffold with TypeScript strict, Vitest, Playwright and a blocked-egress test harness.
- Planning pack, pilot specification, ADRs and the AI build prompt suite.

### Changed

- Toolchain moved to Node 22 LTS.

### Fixed

- Secret-scan fixture key assembled at runtime so the scanner does not flag its own test.

### Security

- `effect` overridden to 3.22.6 to resolve a high-severity ReDoS advisory reached through Prisma.

### Known issues

- See `docs/as-built/LIMITATIONS.md`: race findings F-54-A to F-54-D, integration tests failing under file parallelism, `npm run dev` failing on Node v22.23.5, and the build-time Google Fonts download.
