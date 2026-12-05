# Dependencies and licences — ReviewDesk (as built)

Source: `package.json`, `package-lock.json` and each installed package's own `package.json`, read on 2026-12-05. Stage 63 (supply-chain and licence audit, which would produce `_state/DEPENDENCY-AUDIT.md`) has **not run**; this list is an inventory, not that audit. ReviewDesk's own source has no `LICENSE` file: its licence and IP terms are commercial item RD-06 and still open.

`npm audit --audit-level=high` on 2026-12-05: 0 vulnerabilities. The `overrides` entry `effect: 3.22.6` patches a ReDoS advisory reached through Prisma (recorded in `ai-prompts/_state/PROGRESS.md`).

## Runtime dependencies

| Package              | Version | Licence    | Purpose                               |
| -------------------- | ------- | ---------- | ------------------------------------- |
| `next`               | 16.5.0  | MIT        | Framework                             |
| `react`, `react-dom` | 19.3.1  | MIT        | UI                                    |
| `next-auth`          | 4.24.15 | ISC        | Credentials sign-in, JWT session      |
| `@node-rs/argon2`    | 2.2.2   | MIT        | Argon2id password hashing             |
| `@prisma/client`     | 7.10.1  | Apache-2.0 | Database client                       |
| `@prisma/adapter-pg` | 7.10.1  | Apache-2.0 | PostgreSQL driver adapter             |
| `zod`                | 4.6.7   | MIT        | Validation of env, fixtures and input |

## Development and test dependencies

| Package                                | Version  | Licence    |
| -------------------------------------- | -------- | ---------- |
| `prisma`                               | 7.10.1   | Apache-2.0 |
| `typescript`                           | 5.9.3    | Apache-2.0 |
| `@types/node`                          | 22.20.7  | MIT        |
| `@types/react`                         | 19.3.3   | MIT        |
| `@types/react-dom`                     | 19.3.0   | MIT        |
| `eslint`                               | 10.16.0  | MIT        |
| `eslint-config-next`                   | 16.5.0   | MIT        |
| `prettier`                             | 3.10.2   | MIT        |
| `vitest`                               | 5.1.2    | MIT        |
| `@vitest/coverage-v8`                  | 5.1.2    | MIT        |
| `vite`                                 | 8.4.1    | MIT        |
| `fast-check`                           | 3.23.2   | MIT        |
| `@playwright/test`                     | 1.65.2   | Apache-2.0 |
| `axe-core`, `@axe-core/playwright`     | 4.14.1   | MPL-2.0    |
| `tsx`                                  | 4.23.15  | MIT        |

## Whole lockfile

552 packages in `package-lock.json`. By declared licence: MIT 435, Apache-2.0 48, ISC 41, BSD-2-Clause 8, MPL-2.0 5, BSD-3-Clause 4, BlueOak-1.0.0 3, LGPL-3.0-or-later 2, Unlicense 2, MIT and ISC 1, CC-BY-4.0 1, EPL-2.0 1, CC0-1.0 1.

## Licences that need a human decision

| Package                                                  | Licence           | Reached through                                          | Note                                                                 |
| -------------------------------------------------------- | ----------------- | -------------------------------------------------------- | -------------------------------------------------------------------- |
| `@img/sharp-libvips-linux-x64`, `-linuxmusl-x64` 1.3.5   | LGPL-3.0-or-later | `next` → `sharp` (optional image optimisation binaries)  | Shipped with a production install; the app uses no `next/image`      |
| `elkjs` 0.11.1                                           | EPL-2.0           | `prisma` → `@prisma/studio-core`                         | Development CLI only (Prisma Studio)                                 |
| `caniuse-lite`                                           | CC-BY-4.0         | `next`, `browserslist`                                   | Data licence; attribution                                            |
| `axe-core`, `@axe-core/playwright`                       | MPL-2.0           | direct dev dependency                                    | Test only; not shipped                                               |
| `@visx/vendor` 4.0.0-alpha.0                             | MIT and ISC       | `prisma` → `@prisma/studio-core`                         | Development CLI only; pre-release version                            |

No dependency was added at stage 72.
