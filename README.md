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
