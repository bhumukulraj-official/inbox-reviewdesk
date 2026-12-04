// Prisma 7 configuration (prompt 14). The URL comes from the environment
// only; npm db:* scripts load the gitignored .secrets/local.env through
// `node --env-file-if-exists`. No dotenv dependency is added.
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: process.env["DATABASE_URL"],
  },
});
