import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

// Integration tests use a disposable database (DATABASE_URL_TEST), never a
// shared or production one (prompt 12; 01-AGENT-RULES.md forbids dropping any
// database that is not a disposable test database).
export function setup(): void {
  const secretFile = ".secrets/local.env";
  if (existsSync(secretFile)) {
    process.loadEnvFile(secretFile);
  }
  const testUrl = process.env.DATABASE_URL_TEST;
  if (!testUrl) {
    // No test database configured: integration tests that need one will fail
    // loudly on connect. Unit tests do not need it.
    return;
  }
  if (!existsSync("prisma/schema.prisma")) {
    // Scaffold stage (prompt 12): the data model lands in prompt 14.
    return;
  }
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    env: { ...process.env, DATABASE_URL: testUrl },
    stdio: "inherit",
  });
}
