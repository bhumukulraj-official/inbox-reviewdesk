// Integration-test database helpers. Every integration test runs against the
// disposable *_test database — never a shared or production one
// (01-AGENT-RULES.md; prompt 12 harness).
import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "@/generated/prisma/client";

export function testClient(): PrismaClient {
  const url = process.env.DATABASE_URL_TEST;
  if (!url || !url.includes("_test")) {
    throw new Error(
      "DATABASE_URL_TEST must point at a disposable *_test database (see .env.example)",
    );
  }
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
}

// TRUNCATE does not fire row-level triggers, so append-only tables can be
// cleaned between tests on the disposable test database. Production cleanup
// is the separately reviewed retention path (prompt 39, G11) — never this.
export async function truncateAll(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(
    'TRUNCATE "audit_entry", "posted_mark", "reply_draft", "reply_template", "review", "operator_account", "business" CASCADE;',
  );
}
