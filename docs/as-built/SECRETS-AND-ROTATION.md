# Environment variables, secrets and rotation — ReviewDesk (as built)

Names come from the startup validator `src/lib/env.ts` and the scripts that read `process.env`. Values below are placeholders. Real values live only in the host's secret store; locally they live in the gitignored `.secrets/` folder. `.env.example` is the committed list of names with fake values; it was not re-read at stage 72 because agent tooling is barred from `.env*` files, so a human should check it against this table.

## Application variables (validated at startup by `src/lib/env.ts`)

| Name                                                                                       | Secret? | Required | Default                                  | Notes                                                   |
| ------------------------------------------------------------------------------------------ | ------- | -------- | ---------------------------------------- | ------------------------------------------------------- |
| `DATABASE_URL`                                                                             | **yes** | yes      | —                                        | `postgresql://<user>:<password>@<host>:5432/<db>`       |
| `SESSION_SECRET`                                                                           | **yes** | yes      | —                                        | At least 32 random characters; passed to next-auth as `secret` to sign session cookies |
| `NODE_ENV`                                                                                 | no      | no       | `development`                            | Set `production` on hosts; `next build` refuses `development` |
| `APP_ORIGIN`                                                                               | no      | no       | `http://localhost:3000`                  | The only origin allowed to call server actions          |
| `LOG_LEVEL`                                                                                | no      | no       | `info`                                   | `debug`, `info`, `warn`, `error`                        |
| `SEED_REVIEW_PATH`, `SEED_REVIEW_COUNT`, `SEED_FIXTURE_LABEL`                              | no      | no       | synthetic fixture, 500, `synthetic`      | Seed source and labelling (RD-02)                       |
| `TEMPLATE_VERSION`, `STAR_RATING_VARIABLES`, `EMPTY_VARIABLE_POLICY`                       | no      | no       | `1`, `authorLabel,businessName`, `reject` | Template fill (RD-01)                                   |
| `UNANSWERED_FIRST_RULE`, `REVIEW_TIE_BREAK`, `REVIEW_FILTERS`, `ANSWERED_DEFINITION`       | no      | no       | see `ARCHITECTURE.md` §Rule versions     | Version labels only (G9)                                |
| `POSTED_SEMANTICS`, `EXTERNAL_REFERENCE_RULE`, `POSTED_CONFIRMATION_REQUIRED`              | no      | no       | `operator-confirmed-v1`, `optional-text-v1`, `true` | ADR-004                                    |
| `REPLY_VERSION_LIMIT`, `REPLY_RETENTION_DAYS`, `AUDIT_RETENTION_DAYS`, `BACKUP_RETENTION_DAYS` | no  | no       | 10, 0, 0, 7                              | RD-05; 0 means no automatic deletion                    |

## Script and test variables (not validated by `env.ts`)

| Name                                                     | Secret? | Read by                                                     |
| -------------------------------------------------------- | ------- | ----------------------------------------------------------- |
| `OPERATOR_EMAIL`, `OPERATOR_BUSINESS_NAME`               | no      | `scripts/provision-operator.ts`                             |
| `OPERATOR_PASSWORD`                                      | **yes** | `scripts/provision-operator.ts` (never logged)              |
| `DATABASE_URL_TEST`                                      | yes (local) | `test/setup/global-db.ts`; must point at a disposable `*_test` database |
| `SMOKE_PASSWORD`                                         | **yes** | `e2e/*.spec.ts`; the operator password for e2e runs         |
| `BACKUP_DIR`                                             | no      | `scripts/backup-age-check.ts` (default `backups/`)          |
| `NEXTAUTH_URL`                                           | no      | Not read by app code; next-auth 4 warns in production when it is unset. Set it to the public HTTPS origin on the host |

Local files: `.secrets/local.env` (loaded by `npm run dev`, `start`, `db:*` and the test setup) and `.secrets/e2e.env` (`SMOKE_PASSWORD`). Both are gitignored and must never be committed. When loading `local.env` into a shell with `set -a; . .secrets/local.env`, quote values that contain spaces.

## Rotation steps

Run these at handover, after the client has verified seed, ordering, templates, posted mark and restore (`docs/handover/HANDOVER.md` §Source and access transfer procedure), and again after any suspected exposure.

1. **Operator password.** Set the new `OPERATOR_PASSWORD` in the host secret store, then run `node --env-file=<env-file> node_modules/tsx/dist/cli.mjs scripts/provision-operator.ts --rotate`. Without `--rotate` the script refuses to overwrite. It prints only `{ provisioned, operatorId }`.
2. **`SESSION_SECRET`.** Generate a new value of at least 32 random characters (for example `openssl rand -base64 48`), replace it in the secret store and restart the app. Every existing session cookie stops validating, so every browser must sign in again.
3. **`DATABASE_URL` password.** Change the role's password in PostgreSQL (`ALTER ROLE <role> WITH PASSWORD '<new>'`), update `DATABASE_URL` in the secret store and restart the app. Check `/health/ready` returns 200.
4. **E2E and test credentials.** Rotate `SMOKE_PASSWORD` together with the operator password in any environment where e2e runs. The CI database password in `.github/workflows/ci.yml` is a synthetic, CI-only value and grants nothing outside the CI service container.
5. **Developer access.** Remove developer accounts from the host, database and repository only after the client confirms the steps above.

No step has been performed for a client environment: none exists yet.
