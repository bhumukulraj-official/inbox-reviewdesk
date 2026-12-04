// Prisma client singleton (prompt 15; needed by auth and reused by later
// prompts). Lazy: the client is constructed on first use, so importing this
// module never connects to a database. DATABASE_URL comes from the host
// environment (02-STANDARDS.md §S1 secrets); integration tests use a
// separate client pinned to DATABASE_URL_TEST via test/integration/helpers.
import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "@/generated/prisma/client";

let client: PrismaClient | null = null;

export function getDb(): PrismaClient {
  if (!client) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("DATABASE_URL is required");
    }
    client = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  }
  return client;
}
