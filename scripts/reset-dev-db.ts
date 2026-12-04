// E2E journey reset (prompt 52) — TRUNCATE the synthetic data tables in
// the dev database and re-load the synthetic fixture through the same
// upsert path the server action uses (scripts/seed-dev.ts). Determinism:
// the J1→J4 journeys share one dev database, so the suite resets to a
// known state first. Business rows and operator accounts are NOT
// touched — this only clears review, draft, posted-mark, template and
// audit evidence rows. It must never point at the *_test database.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "../src/generated/prisma/client";
import { seedFromFixture } from "./seed-dev.js";

const secretFile = ".secrets/local.env";
if (existsSync(secretFile)) {
  process.loadEnvFile(secretFile);
}

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("reset-dev-db: DATABASE_URL is not set. See .env.example.");
  process.exit(1);
}
if (databaseUrl.includes("_test")) {
  console.error("reset-dev-db: refusing to run against a *_test database.");
  process.exit(1);
}

const fixturePath =
  process.argv[2] ?? process.env.SEED_REVIEW_PATH ?? "fixtures/seed-reviews.synthetic.json";

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: databaseUrl }),
});

async function main(): Promise<void> {
  // Children first: posted marks reference drafts, drafts reference
  // reviews; templates and audit rows are business-scoped evidence.
  await prisma.$executeRawUnsafe(
    'TRUNCATE "posted_mark", "reply_draft", "review", "reply_template", "audit_entry";',
  );
  const raw = readFileSync(path.resolve(fixturePath), "utf8");
  const result = await seedFromFixture(prisma, JSON.parse(raw));
  console.log(
    `reset-dev-db: truncated; seed created=${result.created} updated=${result.updated} unchanged=${result.unchanged}`,
  );
}

main()
  .catch((error) => {
    console.error("reset-dev-db:", error instanceof Error ? error.message : String(error));
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
