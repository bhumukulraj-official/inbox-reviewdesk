// Apply migrations to the disposable test database used by integration tests.
// Usage: npm run db:seed-test
// Never points at a shared or production database (01-AGENT-RULES.md).
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

const secretFile = ".secrets/local.env";
if (existsSync(secretFile)) {
  process.loadEnvFile(secretFile);
}

const testUrl = process.env.DATABASE_URL_TEST;
if (!testUrl || !testUrl.includes("_test")) {
  console.error("DATABASE_URL_TEST is missing or not a *_test database. See .env.example.");
  process.exit(1);
}

execFileSync("npx", ["prisma", "migrate", "deploy"], {
  env: { ...process.env, DATABASE_URL: testUrl },
  stdio: "inherit",
});
