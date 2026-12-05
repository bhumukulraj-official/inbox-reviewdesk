# Processors — ReviewDesk (as built)

Services that store or handle ReviewDesk data, as the code stands at stage 72. No host or database has been provisioned for staging or production; the rows below describe what the code needs, not a signed contract.

| Processor                 | Role                                                  | Data handled                                | Status                                                         |
| ------------------------- | ----------------------------------------------------- | ------------------------------------------- | -------------------------------------------------------------- |
| Client's application host | Runs the Next.js process (`npm run start`) behind HTTPS | Everything in transit; logs on stdout       | **Not chosen.** Client-owned per `docs/operations/DEPLOYMENT.md` |
| Client's PostgreSQL host  | Stores all seven tables                               | Every item in `DATA-INVENTORY.md`           | **Not chosen.** Local PostgreSQL 17 used in development        |
| Backup storage            | Holds database backups read by `backup-age-check`     | Full database copies                        | **Not configured.** No backup job in the repository            |
| Alert channel             | Backup-age and health alerts                          | Job names, ages and counts only             | **Not configured**                                             |

## Not processors

- **Google.** No runtime request goes to Google: no review sync, no publishing, no fonts at runtime. The e2e origin guard fails any test that sees an external request.
- **Google Fonts at build time.** `src/app/layout.tsx` uses `next/font/google`, so `npm run build` downloads two font files from Google's font servers. No ReviewDesk data is sent; the build machine's IP address is visible to Google. Whether this is acceptable under "any call to Google" is an open item in `LIMITATIONS.md`.
- **npm registry and GitHub.** Used at install and CI time for packages and source; they hold no ReviewDesk data. CI uses a synthetic, CI-only database.
- No analytics, metrics, error-reporting, email or SMS provider is integrated.
